import { freightInputSchema, entryInput, financeCurrency, costCategory } from '@freightos/contracts';
import { postLedgerEntryInTx } from './finance-ledger';
import { decimal, money } from './cpie';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  createDataExportJobSchema,
  customerRecordViewSchema,
  dataExportJobViewSchema,
  dataImportJobViewSchema,
  importDatasetKindSchema,
  importPreviewRequestSchema,
  type DataExportManifest,
  type ImportDatasetKind,
  type ImportRowError,
} from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import type { Response } from 'express';
import JSZip from 'jszip';
import { createHash, randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { AuditLogs, AuditLogsModule, writeAudit } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { CONFIG, type Config } from './config';
import { Database, DatabaseModule } from './database';
import {
  buildTemplateWorkbookBuffer,
  buildXlsxBuffer,
  IMPORT_TEMPLATES,
  MAX_IMPORT_FILE_BYTES,
  parseSpreadsheetBuffer,
  parseTurkishDate,
  parseTurkishNumber,
  resolveColumnMapping,
} from './data-portability-helpers';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import { validateFileMagicBytes } from '@freightos/documents';
import { safeAttachmentName, ClamAvDaemonScanner, ClamAvLocalScanner, UnconfiguredMalwareScanner, LocalPrivateStorageProvider } from './storage-provider';
import { recordMeterEvent, resolveConfiguredUnitCost } from './unit-economics';

const EXPORT_RETENTION_NOTICE =
  'Bu arşiv şirketin kendi operasyon kayıtlarını ve izin verilen belgelerini içerir. Karantinadaki veya üçüncü taraf kısıtlı belgeler dışarıda bırakılmıştır. Otomatik silme yapılmaz.';

const VEHICLE_KINDS = new Set(['TRACTOR', 'RIGID', 'VAN', 'TRAILER']);
const FINANCE_TYPES = new Set(['COST', 'REVENUE', 'EXPENSE']);
const categoryAliases = new Map([
  ['FREIGHT_REVENUE', 'FREIGHT'], ['ACCESSORIAL_REVENUE', 'EXTRA_REVENUE'],
  ['DRIVER_WAGE', 'DRIVER'], ['MAINTENANCE', 'MAINT'], ['TIRE', 'TYRE'],
  ['PARKING', 'PARK'], ['FERRY', 'FERRY_RAIL'],
]);

export function importMoney(raw: unknown) {
  const text = String(raw).trim();
  if (text.length > 32 || (typeof raw === 'string' && /^\d{1,3}\.\d{3}$/.test(text))) return null;
  const normalized = /^\d{1,3}(?:\.\d{3})+,\d+$/.test(text) ? text.replaceAll('.', '').replace(',', '.')
    : /^\d{1,3}(?:,\d{3})+\.\d+$/.test(text) ? text.replaceAll(',', '')
    : typeof raw === 'string' && /^\d{1,3}(?:\.\d{3})+$/.test(text) ? text.replaceAll('.', '')
    : text.replace(',', '.');
  if (!/^\d{1,7}(?:\.\d{1,6})?$/.test(normalized)) return null;
  const result = money(decimal(normalized));
  return result === '0.00' || result.length > 10 ? null : result;
}

async function buildSubscriptionPdfBuffer(
  organizationName: string,
  entries: Array<{ createdAt: Date; kind: string; plan: string | null; note: string | null; amountMinor: number | null; currency: string | null }>,
): Promise<Buffer> {
  return new Promise((resolvePromise, rejectPromise) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
    doc.on('error', rejectPromise);

    doc.fontSize(18).text('ZARVEKT - Abonelik Gecmisi', { align: 'left' });
    doc.moveDown(0.4);
    doc.fontSize(11).text(`Sirket: ${organizationName}`);
    doc.text(`Olusturma Tarihi (UTC): ${new Date().toISOString()}`);
    doc.moveDown(0.8);

    if (entries.length === 0) {
      doc.fontSize(10).text('Kayitli abonelik veya fatura hareketi bulunmamaktadir.');
    } else {
      for (const e of entries) {
        const amt = e.amountMinor !== null && e.amountMinor !== undefined
          ? `${(e.amountMinor / 100).toFixed(2)} ${e.currency ?? ''}`.trim()
          : 'Bilinmiyor';
        doc.fontSize(10).text(
          `${e.createdAt.toISOString().slice(0, 10)} | ${e.kind} | Plan: ${e.plan ?? '-'} | Tutar: ${amt}`,
        );
        if (e.note) doc.fontSize(9).text(`  Not: ${e.note}`);
      }
    }
    doc.moveDown(1.2);
    doc.fontSize(8).text('Bu belge bilgi amacli veri tasinabilirligi ciktisidir; resmi e-fatura yerine gecmez.');
    doc.end();
  });
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function serializeImportJob(row: {
  id: string;
  dataset: string;
  status: string;
  fileName: string;
  fileHash: string;
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorRows: number;
  committedRows: number;
  errors: Prisma.JsonValue;
  previewRows: Prisma.JsonValue;
  mapping: Prisma.JsonValue;
  committedAt: Date | null;
  createdAt: Date;
}) {
  const previewArr = Array.isArray(row.previewRows) ? (row.previewRows as Array<Record<string, unknown>>) : [];
  return dataImportJobViewSchema.parse({
    id: row.id,
    dataset: row.dataset,
    status: row.status,
    fileName: row.fileName,
    fileHash: row.fileHash,
    totalRows: row.totalRows,
    validRows: row.validRows,
    duplicateRows: row.duplicateRows,
    errorRows: row.errorRows,
    committedRows: row.committedRows,
    errors: Array.isArray(row.errors) ? row.errors : [],
    sampleRows: previewArr.slice(0, 20),
    mapping: (row.mapping && typeof row.mapping === 'object' && !Array.isArray(row.mapping)) ? row.mapping : {},
    committedAt: row.committedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

function serializeExportJob(row: {
  id: string;
  organizationId: string;
  trustRequestId: string | null;
  status: string;
  fileName: string | null;
  sizeBytes: number | null;
  contentHash: string | null;
  attempts: number;
  maxAttempts: number;
  errorDetail: string | null;
  expiresAt: Date;
  readyAt: Date | null;
  downloadedAt: Date | null;
  downloadCount: number;
  manifest: Prisma.JsonValue | null;
  createdAt: Date;
}) {
  const isExpired = row.status === 'READY' && row.expiresAt.getTime() <= Date.now();
  return dataExportJobViewSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    trustRequestId: row.trustRequestId,
    status: isExpired ? 'EXPIRED' : row.status,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    contentHash: row.contentHash,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    // Older jobs may contain raw provider errors. Only stable public codes leave the API.
    errorDetail: row.errorDetail === null ? null
      : ['EXPORT_ACCESS_REVOKED', 'EXPORT_REVOKED_CLEANUP_REQUIRED'].includes(row.errorDetail)
        ? row.errorDetail : 'EXPORT_ERROR',
    expiresAt: row.expiresAt.toISOString(),
    readyAt: row.readyAt?.toISOString() ?? null,
    downloadedAt: row.downloadedAt?.toISOString() ?? null,
    downloadCount: row.downloadCount,
    manifest: row.manifest ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class DataPortabilityService {
  private readonly storage: LocalPrivateStorageProvider;

  constructor(
    private readonly db: Database,
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
  ) {
    this.storage = new LocalPrivateStorageProvider(config);
  }

  async getTemplate(dataset: ImportDatasetKind) {
    const buffer = await buildTemplateWorkbookBuffer(dataset);
    return { buffer, fileName: IMPORT_TEMPLATES[dataset].fileName };
  }

  async listImports(request: ApiRequest) {
    const rows = await this.db.dataImportJob.findMany({
      where: { organizationId: request.scope!.organizationId,
        ...(permits(request.scope!.role, 'finance-read') ? {} : { dataset: { not: 'FINANCE' } }) },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map(serializeImportJob);
  }

  async getImport(request: ApiRequest, id: string) {
    const row = await this.db.dataImportJob.findFirst({
      where: { id, organizationId: request.scope!.organizationId },
    });
    if (!row || (row.dataset === 'FINANCE' && !permits(request.scope!.role, 'finance-read'))) throw new NotFoundException();
    return serializeImportJob(row);
  }

  async listCustomers(request: ApiRequest) {
    const rows = await this.db.customerRecord.findMany({
      where: { organizationId: request.scope!.organizationId, archivedAt: null },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return rows.map(r => customerRecordViewSchema.parse({
      id: r.id,
      name: r.name,
      taxNumber: r.taxNumber,
      city: r.city,
      country: r.country,
      contactName: r.contactName,
      email: r.email,
      phone: r.phone,
      notes: r.notes,
      externalCode: r.externalCode,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async previewImport(request: ApiRequest, input: z.infer<typeof importPreviewRequestSchema>) {
    const bytes = Buffer.from(input.base64Content, 'base64');
    if (!bytes.length || bytes.length > MAX_IMPORT_FILE_BYTES || bytes.toString('base64') !== input.base64Content) {
      throw new BadRequestException({ code: 'INVALID_FILE_SIZE' });
    }
    await this.store.write(request, 'dispatch', async () => {
      if (input.dataset === 'FINANCE' && !permits(request.scope!.role, 'finance-read')) throw new ForbiddenException();
    });
    const mode = this.config?.documents.malwareScannerMode;
    const scanner = mode === 'CLAMAV_DAEMON' ? new ClamAvDaemonScanner(this.config)
      : mode === 'CLAMAV_LOCAL' ? new ClamAvLocalScanner(this.config) : new UnconfiguredMalwareScanner();
    const result = await scanner.scan(bytes, 'application/octet-stream');
    if (result.scanStatus !== 'CLEAN' || result.quarantined) {
      await this.audit.denied(request);
      throw new ForbiddenException({ code: 'CLEAN_SCAN_REQUIRED' });
    }
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const canReadFinance = permits(request.scope!.role, 'finance-read');
      if (input.dataset === 'FINANCE' && !canReadFinance) throw new ForbiddenException();
      const existingJob = await tx.dataImportJob.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existingJob) {
        if (existingJob.dataset === 'FINANCE' && !canReadFinance) throw new ForbiddenException();
        if (existingJob.dataset !== input.dataset || existingJob.fileHash !== sha256(Buffer.from(input.base64Content, 'base64'))) {
          operationConflict('IMPORT_KEY_CONFLICT', 'Bu işlem anahtarı farklı bir içe aktarma için kullanıldı.');
        }
        return serializeImportJob(existingJob);
      }

      const fileHash = sha256(bytes);

      let parsed;
      try {
        parsed = await parseSpreadsheetBuffer(input.fileName, bytes);
      } catch (err) {
        const code = err instanceof Error && /^[A-Z_]{3,64}$/.test(err.message) ? err.message : 'PARSE_ERROR';
        throw new BadRequestException({ code, message: 'Excel/CSV dosyası okunamadı. Şablonu kullanın.' });
      }

      const mapping = resolveColumnMapping(input.dataset, parsed.headers, input.mapping);
      const errors: ImportRowError[] = [...parsed.formulaErrors];
      const validRows: Array<Record<string, unknown>> = [];
      let duplicateRows = 0;

      const pick = (values: Record<string, unknown>, key: string): string => {
        const col = mapping[key];
        if (!col) return '';
        const raw = values[col];
        return raw === null || raw === undefined ? '' : String(raw).trim();
      };

      // Preload existing tenant dedupe keys
      const seenKeys = new Set<string>();
      const tripMap = new Map<string, string>();
      const incompleteTrips = new Set<string>();
      const vehiclePlates = new Set<string>();
      if (input.dataset === 'VEHICLES') {
        const rows = await tx.vehicle.findMany({ where: { organizationId }, select: { plate: true } });
        rows.forEach(r => seenKeys.add(r.plate.trim().toUpperCase()));
      } else if (input.dataset === 'DRIVERS') {
        const rows = await tx.driver.findMany({ where: { organizationId }, select: { firstName: true, lastName: true, workEmail: true } });
        rows.forEach(r => seenKeys.add((r.workEmail ?? `${r.firstName}|${r.lastName}`).trim().toLowerCase()));
      } else if (input.dataset === 'CUSTOMERS') {
        const rows = await tx.customerRecord.findMany({ where: { organizationId }, select: { name: true, taxNumber: true } });
        rows.forEach(r => seenKeys.add((r.taxNumber || r.name).trim().toLowerCase()));
      } else if (input.dataset === 'FINANCE') {
        const [entries, trips] = await Promise.all([
          tx.financeEntry.findMany({ where: { organizationId }, select: { kind: true, externalRef: true } }),
          tx.trip.findMany({ where: { organizationId }, select: { id: true, reference: true, status: true } }),
        ]);
        entries.forEach(r => { if (r.externalRef) seenKeys.add(`${r.kind}|${r.externalRef.trim().toLowerCase()}`); });
        trips.forEach(t => {
          tripMap.set(t.reference.trim().toUpperCase(), t.id);
          if (t.status !== 'COMPLETED') incompleteTrips.add(t.id);
        });
      } else if (input.dataset === 'TRIPS') {
        const [trips, vehicles] = await Promise.all([
          tx.trip.findMany({ where: { organizationId }, select: { reference: true } }),
          tx.vehicle.findMany({ where: { organizationId }, select: { plate: true } }),
        ]);
        trips.forEach(r => seenKeys.add(r.reference.trim().toUpperCase()));
        vehicles.forEach(v => vehiclePlates.add(v.plate.trim().toUpperCase()));
      }

      for (const row of parsed.rows) {
        const r = row.rowNumber;
        if (input.dataset === 'VEHICLES') {
          const plate = pick(row.values, 'plate').toUpperCase();
          const kind = pick(row.values, 'kind').toUpperCase() || 'TRACTOR';
          const brand = pick(row.values, 'brand');
          const model = pick(row.values, 'model');
          const yearRaw = pick(row.values, 'year');
          const payloadRaw = pick(row.values, 'payloadKg');
          const fuelTypeRaw = pick(row.values, 'fuelType').toUpperCase();
          const ALLOWED_FUEL_TYPES = new Set(['DIESEL', 'HVO', 'B100', 'LNG', 'CNG', 'ELECTRIC', 'HYDROGEN']);

          if (!plate || !brand || !model) {
            errors.push({ row: r, column: !plate ? 'Plaka' : !brand ? 'Marka' : 'Model', code: 'REQUIRED', message: 'Plaka, marka ve model zorunludur.' });
            continue;
          }
          if (!VEHICLE_KINDS.has(kind)) {
            errors.push({ row: r, column: 'Tur', code: 'INVALID_ENUM', message: `Geçersiz araç türü: ${kind} (TRACTOR, RIGID, VAN, TRAILER)` });
            continue;
          }
          if (fuelTypeRaw) {
            if (kind === 'TRAILER') {
              errors.push({ row: r, column: 'Yakit', code: 'TRAILER_FUEL_FORBIDDEN', message: 'TRAILER satırında yakıt/enerji türü belirtilemez.' });
              continue;
            }
            if (!ALLOWED_FUEL_TYPES.has(fuelTypeRaw)) {
              errors.push({ row: r, column: 'Yakit', code: 'INVALID_ENUM', message: `Geçersiz enerji türü: ${fuelTypeRaw} (DIESEL, HVO, B100, LNG, CNG, ELECTRIC, HYDROGEN)` });
              continue;
            }
          }
          if (seenKeys.has(plate)) {
            duplicateRows++;
            errors.push({ row: r, column: 'Plaka', code: 'DUPLICATE', message: `Plaka zaten kayıtlı veya tekrar ediyor: ${plate}` });
            continue;
          }
          const year = yearRaw ? Math.round(parseTurkishNumber(yearRaw) ?? NaN) : null;
          const payloadKg = payloadRaw ? Math.round(parseTurkishNumber(payloadRaw) ?? NaN) : null;
          seenKeys.add(plate);
          validRows.push({ plate, kind, brand, model, year: Number.isFinite(year) ? year : null, payloadKg: Number.isFinite(payloadKg) ? payloadKg : null });
        } else if (input.dataset === 'DRIVERS') {
          const firstName = pick(row.values, 'firstName');
          const lastName = pick(row.values, 'lastName');
          const workEmail = pick(row.values, 'workEmail').toLowerCase() || null;
          const workPhone = pick(row.values, 'workPhone') || null;
          const licenseClass = pick(row.values, 'licenseClass').toUpperCase() || 'CE';
          const licenseExpiresRaw = pick(row.values, 'licenseExpires');
          const licenseExpires = licenseExpiresRaw ? parseTurkishDate(row.values[mapping.licenseExpires] ?? licenseExpiresRaw) : null;
          if (!firstName || !lastName) {
            errors.push({ row: r, column: !firstName ? 'Ad' : 'Soyad', code: 'REQUIRED', message: 'Ad ve soyad zorunludur.' });
            continue;
          }
          if (licenseExpiresRaw && !licenseExpires) {
            errors.push({ row: r, column: 'Ehliyet Bitis Tarihi', code: 'INVALID_DATE', message: 'Tarih GG.AA.YYYY veya YYYY-AA-GG formatında olmalıdır.' });
            continue;
          }
          const dedupeKey = (workEmail ?? `${firstName}|${lastName}`).toLowerCase();
          if (seenKeys.has(dedupeKey)) {
            duplicateRows++;
            errors.push({ row: r, column: workEmail ? 'E-posta' : 'Ad', code: 'DUPLICATE', message: 'Sürücü zaten kayıtlı veya tekrar ediyor.' });
            continue;
          }
          seenKeys.add(dedupeKey);
          validRows.push({ firstName, lastName, workEmail, workPhone, licenseClass, licenseExpires });
        } else if (input.dataset === 'CUSTOMERS') {
          const name = pick(row.values, 'name');
          const taxNumber = pick(row.values, 'taxNumber') || null;
          const city = pick(row.values, 'city') || null;
          const country = pick(row.values, 'country').toUpperCase().slice(0, 2) || null;
          const contactName = pick(row.values, 'contactName') || null;
          const email = pick(row.values, 'email').toLowerCase() || null;
          const phone = pick(row.values, 'phone') || null;
          const externalCode = pick(row.values, 'externalCode') || null;
          const notes = pick(row.values, 'notes') || null;
          if (!name) {
            errors.push({ row: r, column: 'Unvan', code: 'REQUIRED', message: 'Müşteri ünvanı zorunludur.' });
            continue;
          }
          const dedupeKey = (taxNumber || name).toLowerCase();
          if (seenKeys.has(dedupeKey)) {
            duplicateRows++;
            errors.push({ row: r, column: taxNumber ? 'Vergi No' : 'Unvan', code: 'DUPLICATE', message: 'Müşteri zaten kayıtlı veya tekrar ediyor.' });
            continue;
          }
          seenKeys.add(dedupeKey);
          validRows.push({ name, taxNumber, city, country, contactName, email, phone, externalCode, notes });
        } else if (input.dataset === 'FINANCE') {
          const type = pick(row.values, 'type').toUpperCase();
          const rawCategory = pick(row.values, 'category').toUpperCase();
          const category = categoryAliases.get(rawCategory) ?? rawCategory;
          const collection = pick(row.values, 'collection').toUpperCase();
          const amount = importMoney(row.values[mapping.amount] ?? pick(row.values, 'amount'));
          const currency = pick(row.values, 'currency').toUpperCase();
          const entryDate = parseTurkishDate(row.values[mapping.entryDate] ?? pick(row.values, 'entryDate'));
          const description = pick(row.values, 'description');
          const reference = pick(row.values, 'reference') || null;
          const tripReference = pick(row.values, 'tripReference').toUpperCase();

          if (!FINANCE_TYPES.has(type)) {
            errors.push({ row: r, column: 'Tur', code: 'INVALID_ENUM', message: 'Tür REVENUE, EXPENSE veya COST olmalıdır.' });
            continue;
          }
          const kind = type === 'REVENUE' ? 'REVENUE' : 'COST';
          if (kind === 'REVENUE'
            ? !['FREIGHT', 'EXTRA_REVENUE'].includes(category) || !reference || !['PAID','UNPAID','PARTIAL'].includes(collection)
            : !costCategory.safeParse(category).success || category === 'RISK' || collection) {
            errors.push({ row: r, column: 'Kategori', code: 'INVALID_ENUM', message: 'Kategori ve tür uyuşmalı. Gelir için belge numarası ve tahsilat durumu zorunludur.' });
            continue;
          }
          if (amount === null) {
            errors.push({ row: r, column: 'Tutar', code: 'INVALID_NUMBER', message: 'Geçerli pozitif sayı girin (ör. 1.250,50).' });
            continue;
          }
          if (!financeCurrency.safeParse(currency).success) {
            errors.push({ row: r, column: 'Para Birimi', code: 'INVALID_CURRENCY', message: 'Para birimi TRY, EUR, USD veya GBP olmalıdır.' });
            continue;
          }
          if (!entryDate) {
            errors.push({ row: r, column: 'Tarih', code: 'INVALID_DATE', message: 'Tarih GG.AA.YYYY veya YYYY-AA-GG formatında olmalıdır.' });
            continue;
          }
          if (!description || description.length > 120 || (reference && reference.length > 120)) {
            errors.push({ row: r, column: 'Aciklama', code: 'REQUIRED', message: 'Açıklama zorunludur. Açıklama ve belge numarası en fazla 120 karakter olmalıdır.' });
            continue;
          }
          if (!tripReference) {
            errors.push({ row: r, column: 'Sefer Referansi', code: 'TRIP_MATCH_REQUIRED', message: 'Güvenli finans aktarımı için doğrulanmış sefer referansı zorunludur.' });
            continue;
          }
          const tripId = tripMap.get(tripReference);
          if (!tripId) {
            errors.push({ row: r, column: 'Sefer Referansi', code: 'TRIP_NOT_FOUND', message: `Kuruluşta bu referansla sefer bulunamadı: ${tripReference}` });
            continue;
          }
          if (incompleteTrips.has(tripId)) {
            errors.push({ row: r, column: 'Sefer Referansi', code: 'TRIP_INCOMPLETE', message: 'Sefer tamamlanmalı.' });
            continue;
          }
          const dedupeKey = reference ? `${kind}|${reference.toLowerCase()}` : null;
          if (dedupeKey && seenKeys.has(dedupeKey)) {
            duplicateRows++;
            errors.push({ row: r, column: 'Belge No', code: 'DUPLICATE', message: `Belge numarası zaten kayıtlı: ${reference}` });
            continue;
          }
          if (dedupeKey) seenKeys.add(dedupeKey);
          validRows.push({ financeVersion: 1, type: kind, kind, category, amount, collection, currency, entryDate, description, reference, tripReference, tripId });
        } else if (input.dataset === 'FREIGHT') {
          const parsedLoad = freightInputSchema.safeParse({
            originCity: pick(row.values, 'originCity'), originCountry: pick(row.values, 'originCountry').toUpperCase(),
            destinationCity: pick(row.values, 'destinationCity'), destinationCountry: pick(row.values, 'destinationCountry').toUpperCase(),
            cargo: pick(row.values, 'cargo'), pickupDate: parseTurkishDate(row.values[mapping.pickupDate]),
            weightKg: parseTurkishNumber(row.values[mapping.weightKg]),
            rateAmount: pick(row.values, 'rateAmount').replace(',', '.'), currency: pick(row.values, 'currency').toUpperCase(),
          });
          if (!parsedLoad.success) {
            errors.push({ row: r, column: String(parsedLoad.error.issues[0].path[0]), code: 'INVALID_VALUE', message: 'Yük satırını kontrol edin.' });
            continue;
          }
          const key = JSON.stringify({ ...parsedLoad.data, rateAmount: Number(parsedLoad.data.rateAmount).toFixed(2) });
          if (seenKeys.has(key)) {
            duplicateRows++;
            errors.push({ row: r, column: null, code: 'DUPLICATE', message: 'Dosyada aynı yük zaten var.' });
            continue;
          }
          seenKeys.add(key);
          validRows.push(parsedLoad.data);
        } else if (input.dataset === 'TRIPS') {
          const reference = pick(row.values, 'reference').toUpperCase();
          const vehiclePlate = pick(row.values, 'vehiclePlate').toUpperCase();
          const originCity = pick(row.values, 'originCity');
          const destinationCity = pick(row.values, 'destinationCity');
          const plannedPickup = parseTurkishDate(row.values[mapping.plannedPickup] ?? pick(row.values, 'plannedPickup'));
          const plannedDelivery = parseTurkishDate(row.values[mapping.plannedDelivery] ?? pick(row.values, 'plannedDelivery'));
          const note = pick(row.values, 'note') || null;
          if (!reference || !vehiclePlate || !originCity || !destinationCity || !plannedPickup || !plannedDelivery) {
            errors.push({ row: r, column: null, code: 'REQUIRED', message: 'Sefer referansı, plaka, şehirler ve geçerli tarihler zorunludur.' });
            continue;
          }
          if (reference.length > 24) {
            errors.push({ row: r, column: 'Referans', code: 'TOO_LONG', message: 'Sefer referansı en fazla 24 karakter olabilir.' });
            continue;
          }
          if (plannedDelivery < plannedPickup) {
            errors.push({ row: r, column: 'Teslim Tarihi', code: 'INVALID_DATE_RANGE', message: 'Teslim tarihi yükleme tarihinden önce olamaz.' });
            continue;
          }
          if (!vehiclePlates.has(vehiclePlate)) {
            errors.push({ row: r, column: 'Plaka', code: 'VEHICLE_NOT_FOUND', message: `Kuruluş filosunda araç plakası bulunamadı: ${vehiclePlate}` });
            continue;
          }
          if (seenKeys.has(reference)) {
            duplicateRows++;
            errors.push({ row: r, column: 'Referans', code: 'DUPLICATE', message: `Sefer referansı zaten kayıtlı: ${reference}` });
            continue;
          }
          seenKeys.add(reference);
          validRows.push({ reference, vehiclePlate, originCity, destinationCity, plannedPickup, plannedDelivery, note });
        }
      }

      const job = await tx.dataImportJob.create({
        data: {
          id: randomUUID(),
          organizationId,
          createdById: request.scope!.userId,
          dataset: input.dataset,
          status: 'PREVIEWED',
          fileName: input.fileName.slice(0, 160),
          fileHash,
          cleanScanAt: result.scannedAt,
          idempotencyKey: input.idempotencyKey,
          mapping: mapping as Prisma.InputJsonObject,
          totalRows: parsed.rows.length,
          validRows: validRows.length,
          duplicateRows,
          errorRows: errors.length,
          committedRows: 0,
          errors: errors as unknown as Prisma.InputJsonArray,
          previewRows: validRows as unknown as Prisma.InputJsonArray,
        },
      });
      await this.audit.record(request, 'DATA_IMPORT_PREVIEWED', { resourceId: job.id }, tx);
      return serializeImportJob(job);
    });
  }

  async commitImport(request: ApiRequest, jobId: string) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      const job = await tx.dataImportJob.findFirst({ where: { id: jobId, organizationId } });
      if (!job || (job.dataset === 'FINANCE' && !permits(request.scope!.role, 'finance-read'))) throw new NotFoundException();
      if (job.status === 'COMMITTED') {
        return serializeImportJob(job);
      }
      if (job.status === 'FAILED') {
        operationConflict('IMPORT_FAILED', 'Başarısız içe aktarma işi onaylanamaz.');
      }

      if (!job.cleanScanAt) operationConflict('CLEAN_PREVIEW_REQUIRED', 'Dosyayı yeniden tarayıp önizleyin.');
      const rows = Array.isArray(job.previewRows) ? (job.previewRows as Array<Record<string, unknown>>) : [];
      let committed = 0;

      if (job.dataset === 'FREIGHT') {
        const loads = rows.map(row => {
          const data = freightInputSchema.parse(row);
          return { ...data, id: randomUUID(), organizationId, pickupDate: new Date(data.pickupDate) };
        });
        const result = await tx.freightListing.createMany({ data: loads });
        committed = result.count;
        for (const load of loads) await this.audit.record(request, 'FREIGHT_CREATED', { resourceId: load.id }, tx);
      } else if (job.dataset === 'CUSTOMERS') {
        for (const r of rows) {
          await tx.customerRecord.create({
            data: {
              id: randomUUID(),
              organizationId,
              name: String(r.name),
              taxNumber: r.taxNumber ? String(r.taxNumber) : null,
              city: r.city ? String(r.city) : null,
              country: r.country ? String(r.country) : null,
              contactName: r.contactName ? String(r.contactName) : null,
              email: r.email ? String(r.email) : null,
              phone: r.phone ? String(r.phone) : null,
              externalCode: r.externalCode ? String(r.externalCode) : null,
              notes: r.notes ? String(r.notes) : null,
            },
          });
          committed++;
        }
      } else if (job.dataset === 'DRIVERS') {
        for (const r of rows) {
          await tx.driver.create({
            data: {
              id: randomUUID(),
              organizationId,
              firstName: String(r.firstName),
              lastName: String(r.lastName),
              workEmail: r.workEmail ? String(r.workEmail) : null,
              workPhone: r.workPhone ? String(r.workPhone) : null,
              licenseClass: String(r.licenseClass ?? 'CE'),
              licenseExpires: r.licenseExpires ? new Date(`${String(r.licenseExpires)}T00:00:00Z`) : null,
              status: 'AVAILABLE',
            },
          });
          committed++;
        }
      } else if (job.dataset === 'VEHICLES') {
        for (const r of rows) {
          const plate = String(r.plate);
          const plateKey = plate.replace(/[^A-Z0-9]/gi, '').toUpperCase();
          await tx.vehicle.create({
            data: {
              id: randomUUID(),
              organizationId,
              plate,
              plateCountry: 'TR',
              plateKey,
              type: String(r.kind) as 'TRACTOR' | 'RIGID' | 'VAN' | 'TRAILER',
              make: String(r.brand),
              model: String(r.model),
              modelYear: typeof r.year === 'number' ? r.year : null,
              payloadKg: typeof r.payloadKg === 'number' ? r.payloadKg : null,
              status: 'AVAILABLE',
            },
          });
          committed++;
        }
      } else if (job.dataset === 'FINANCE') {
        const tripIds = [...new Set(rows.map(r => (typeof r.tripId === 'string' ? r.tripId : '')).filter(Boolean))];
        if (!rows.length || tripIds.length === 0 || rows.some(r => typeof r.tripId !== 'string' || !r.tripId)) {
          operationConflict('FINANCE_TRIP_MATCH_REQUIRED', 'Gelir-gider satırları için doğrulanmış sefer eşleştirmesi gerekli.');
        }
        const existingTrips = await tx.trip.findMany({
          where: { organizationId, id: { in: tripIds } },
          select: { id: true, reference: true },
        });
        const verifiedTripIds = new Set(existingTrips.map(t => t.id));
        if (rows.some(r => !verifiedTripIds.has(String(r.tripId)))) {
          operationConflict('FINANCE_TRIP_MATCH_REQUIRED', 'Eşleştirilen seferlerden biri bulunamadı veya başka bir kuruluşa ait.');
        }
        for (const r of rows) {
          const kind = r.kind === 'REVENUE' || r.type === 'REVENUE' ? 'REVENUE' : 'COST';
          if (!permits(request.scope!.role, kind === 'REVENUE' ? 'finance-revenue' : 'finance-cost')) {
            throw new ForbiddenException();
          }
          if (r.financeVersion !== 1) throw new ConflictException({ code: 'FINANCE_PREVIEW_REQUIRED' });
          const parsed = entryInput.safeParse({
            id: randomUUID(), category: r.category, currency: r.currency, quantity: '1',
            unit: 'entry', unitPrice: r.amount, transactionOn: r.entryDate,
            description: r.description, externalRef: r.reference ?? undefined,
            collection: r.collection || undefined,
            source: { label: 'EXCEL_IMPORT/' + job.id, evidence: 'C' },
          });
          if (!parsed.success || !decimal(parsed.data.unitPrice).gt(0)) {
            throw new ConflictException({ code: 'FINANCE_PREVIEW_REQUIRED' });
          }
          await postLedgerEntryInTx({ tx, request, audit: this.audit, organizationId,
            tripId: String(r.tripId), kind, input: parsed.data });
          committed++;
        }
      } else if (job.dataset === 'TRIPS') {
        throw new ConflictException({
          code: 'TRIPS_MANUAL_MATCH_REQUIRED',
          message: 'Sefer içe aktarma önizlemesi hazır; araç/sürücü/yük eşleştirmesi olmadan doğrudan sefer oluşturulamaz.',
        });
      }

      const updated = await tx.dataImportJob.update({
        where: { id: job.id, organizationId },
        data: { status: 'COMMITTED', committedRows: committed, committedAt: new Date() },
      });
      await this.audit.record(request, 'DATA_IMPORT_COMMITTED', { resourceId: job.id }, tx);
      return serializeImportJob(updated);
    });
  }

  async listExports(request: ApiRequest) {
    const rows = await this.db.dataExportJob.findMany({
      where: { organizationId: request.scope!.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map(serializeExportJob);
  }

  async getExport(request: ApiRequest, id: string) {
    const row = await this.db.dataExportJob.findFirst({
      where: { id, organizationId: request.scope!.organizationId },
    });
    if (!row) throw new NotFoundException();
    return serializeExportJob(row);
  }

  async createExportJob(request: ApiRequest, input: z.infer<typeof createDataExportJobSchema>) {
    const orgId = request.scope!.organizationId;
    const job = await this.store.write(request, 'team', async (tx, organizationId) => {
      if (input.trustRequestId) {
        const trustReq = await tx.trustRequest.findFirst({
          where: { id: input.trustRequestId, organizationId, kind: 'EXPORT', status: 'COMPLETED' },
        });
        if (!trustReq) throw new NotFoundException();
      }
      const created = await tx.dataExportJob.create({
        data: {
          id: randomUUID(),
          organizationId,
          requestedById: request.scope!.userId,
          trustRequestId: input.trustRequestId ?? null,
          includeDocuments: input.includeDocuments,
          status: 'QUEUED',
          expiresAt: new Date(Date.now() + input.ttlHours * 3_600_000),
        },
      });
      await this.audit.record(request, 'DATA_EXPORT_REQUESTED', { resourceId: created.id }, tx);
      return created;
    });

    // Run asynchronously so HTTP returns 202/201 promptly with job status
    setImmediate(() => {
      void this.processExportJob(job.id, orgId, input.includeDocuments);
    });

    return serializeExportJob(job);
  }

  private readonly inFlightExports = new Map<string, Promise<void>>();
  private readonly pendingExportRetries = new Map<string, { organizationId: string; includeDocuments: boolean }>();
  static readonly STALE_PROCESSING_MS = 10 * 60_000;

  async retryExportJob(request: ApiRequest, jobId: string) {
    const staleBefore = new Date(Date.now() - DataPortabilityService.STALE_PROCESSING_MS);
    const job = await this.store.write(request, 'team', async (tx, organizationId) => {
      const existing = await tx.dataExportJob.findFirst({ where: { id: jobId, organizationId } });
      if (!existing) throw new NotFoundException();
      if (existing.status === 'READY') {
        operationConflict('EXPORT_ALREADY_READY', 'Dışa aktarma arşivi zaten hazır.');
      }
      if (existing.status === 'PROCESSING' && existing.updatedAt >= staleBefore) {
        operationConflict('EXPORT_IN_PROGRESS', 'Dışa aktarma arşivi şu anda hazırlanıyor.');
      }
      if (existing.attempts >= existing.maxAttempts) {
        operationConflict('EXPORT_MAX_ATTEMPTS', 'Maksimum yeniden deneme sayısına ulaşıldı.');
      }
      const reset = await tx.dataExportJob.updateMany({
        where: {
          id: existing.id,
          organizationId,
          attempts: { lt: existing.maxAttempts },
          OR: [
            { status: 'FAILED' },
            { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
          ],
        },
        data: { status: 'QUEUED', errorDetail: null },
      });
      if (reset.count === 0) {
        operationConflict('EXPORT_STATE_CHANGED', 'Dışa aktarma işi durumu değişti; lütfen yenileyin.');
      }
      return tx.dataExportJob.findFirstOrThrow({ where: { id: existing.id, organizationId } });
    });

    setImmediate(() => {
      void this.processExportJob(job.id, job.organizationId, job.includeDocuments, { recheckAfterInFlight: true });
    });
    return serializeExportJob(job);
  }

  async processExportJob(
    jobId: string,
    organizationId: string,
    includeDocuments = true,
    options?: { recheckAfterInFlight?: boolean },
  ) {
    const existing = this.inFlightExports.get(jobId);
    if (existing) {
      if (options?.recheckAfterInFlight) {
        this.pendingExportRetries.set(jobId, { organizationId, includeDocuments });
      }
      await existing;
      return;
    }
    const run = this.executeExportJobLoop(jobId, organizationId, includeDocuments)
      .finally(() => {
        this.inFlightExports.delete(jobId);
        this.pendingExportRetries.delete(jobId);
      });
    this.inFlightExports.set(jobId, run);
    await run;
  }

  private async executeExportJobLoop(jobId: string, organizationId: string, includeDocuments: boolean) {
    let next: { organizationId: string; includeDocuments: boolean } | undefined = { organizationId, includeDocuments };
    while (next) {
      const current = next;
      next = undefined;
      await this.executeExportJob(jobId, current.organizationId, current.includeDocuments);
      const queued = this.pendingExportRetries.get(jobId);
      if (queued) {
        this.pendingExportRetries.delete(jobId);
        next = queued;
      }
    }
  }

  private async executeExportJob(jobId: string, organizationId: string, includeDocuments = true) {
    const staleBefore = new Date(Date.now() - DataPortabilityService.STALE_PROCESSING_MS);
    const current = await this.db.dataExportJob.findFirst({
      where: { id: jobId, organizationId },
      select: { id: true, status: true, attempts: true, maxAttempts: true, updatedAt: true },
    });
    if (!current || current.status === 'READY' || current.attempts >= current.maxAttempts) return;

    // Monotonic fencing token: only the worker that transitions attempts -> attempts + 1 owns this execution.
    const expectedAttempt = current.attempts + 1;
    const claimed = await this.db.dataExportJob.updateMany({
      where: {
        id: jobId,
        organizationId,
        attempts: current.attempts,
        OR: [
          { status: { in: ['QUEUED', 'FAILED'] } },
          { status: 'PROCESSING', updatedAt: { lt: staleBefore } },
        ],
      },
      data: { status: 'PROCESSING', attempts: expectedAttempt },
    });
    if (claimed.count === 0) return;
    const job = await this.db.dataExportJob.findFirst({ where: { id: jobId, organizationId } });
    if (!job) return;
    const storageKey = `org/${organizationId}/exports/${job.id}-a${expectedAttempt}.zip`;
    let writtenToStorage = false;

    const revoked = new Error('EXPORT_ACCESS_REVOKED');
    const requireRequester = async (db: Pick<Prisma.TransactionClient, 'organizationMembership'>) => {
      const member = await db.organizationMembership.findFirst({
        where: { userId: job.requestedById, organizationId, user: { disabledAt: null } },
        select: { role: true },
      });
      if (!member || !permits(member.role, 'team')) throw revoked;
    };
    try {
      await requireRequester(this.db);
      const [org, vehicles, drivers, trips, customers, financeEntries, estimates, billingEntries, documents] =
        await Promise.all([
          this.db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { id: true, name: true } }),
          this.db.vehicle.findMany({ where: { organizationId }, orderBy: { plate: 'asc' }, take: 5000 }),
          this.db.driver.findMany({ where: { organizationId }, orderBy: { lastName: 'asc' }, take: 5000 }),
          this.db.trip.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 5000 }),
          this.db.customerRecord.findMany({ where: { organizationId, archivedAt: null }, orderBy: { name: 'asc' }, take: 5000 }),
          this.db.financeEntry.findMany({ where: { organizationId }, orderBy: { transactionOn: 'desc' }, take: 5000 }),
          this.db.financialEstimate.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 5000 }),
          this.db.billingEntry.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
          includeDocuments && job.includeDocuments
            ? this.db.document.findMany({
                where: { organizationId, status: { in: ['ACTIVE', 'ARCHIVED'] }, anonymizedAt: null },
                include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
                take: 200,
              })
            : Promise.resolve([]),
        ]);

      const zip = new JSZip();
      const files: DataExportManifest['files'] = [];
      const excludedDocuments: DataExportManifest['excludedDocuments'] = [];

      let remaining = 48 * 1024 * 1024;
      const addFile = (path: string, buf: Buffer, rowCount?: number) => {
        if (buf.length > remaining || zip.file(path)) throw new Error('EXPORT_LIMIT');
        remaining -= buf.length;
        zip.file(path, buf);
        files.push({ path, sha256: sha256(buf), sizeBytes: buf.byteLength, ...(rowCount !== undefined ? { rowCount } : {}) });
      };

      addFile('Araclar.xlsx', await buildXlsxBuffer('Araclar', [
        { key: 'plate', header: 'Plaka' },
        { key: 'type', header: 'Tur' },
        { key: 'make', header: 'Marka' },
        { key: 'model', header: 'Model' },
        { key: 'modelYear', header: 'Yil' },
        { key: 'payloadKg', header: 'Kapasite (kg)' },
        { key: 'status', header: 'Durum' },
      ], vehicles.map(v => ({ ...v }))), vehicles.length);

      addFile('Suruculer.xlsx', await buildXlsxBuffer('Suruculer', [
        { key: 'firstName', header: 'Ad' },
        { key: 'lastName', header: 'Soyad' },
        { key: 'workEmail', header: 'E-posta' },
        { key: 'workPhone', header: 'Telefon' },
        { key: 'licenseClass', header: 'Ehliyet Sinifi' },
        { key: 'licenseExpires', header: 'Ehliyet Bitis' },
        { key: 'status', header: 'Durum' },
      ], drivers.map(d => ({ ...d }))), drivers.length);

      addFile('Seferler.xlsx', await buildXlsxBuffer('Seferler', [
        { key: 'reference', header: 'Referans' },
        { key: 'status', header: 'Durum' },
        { key: 'vehiclePlate', header: 'Plaka' },
        { key: 'driverName', header: 'Surucu' },
        { key: 'plannedPickup', header: 'Planlanan Yukleme' },
        { key: 'plannedDelivery', header: 'Planlanan Teslim' },
        { key: 'startKm', header: 'Baslangic Km' },
        { key: 'endKm', header: 'Bitis Km' },
      ], trips.map(t => ({ ...t }))), trips.length);

      addFile('Musteriler.xlsx', await buildXlsxBuffer('Musteriler', [
        { key: 'name', header: 'Unvan' },
        { key: 'taxNumber', header: 'Vergi No' },
        { key: 'city', header: 'Sehir' },
        { key: 'country', header: 'Ulke' },
        { key: 'contactName', header: 'Yetkili' },
        { key: 'email', header: 'E-posta' },
        { key: 'phone', header: 'Telefon' },
        { key: 'externalCode', header: 'Dis Kod' },
      ], customers.map(c => ({ ...c }))), customers.length);

      addFile('Gelir-Gider.xlsx', await buildXlsxBuffer('Gelir-Gider', [
        { key: 'transactionOn', header: 'Tarih' },
        { key: 'kind', header: 'Tur' },
        { key: 'category', header: 'Kategori' },
        { key: 'amount', header: 'Tutar' },
        { key: 'currency', header: 'Para Birimi' },
        { key: 'description', header: 'Aciklama' },
        { key: 'externalRef', header: 'Belge No' },
      ], financeEntries.map(f => {
        const d = (f.details ?? {}) as Record<string, unknown>;
        return {
          transactionOn: f.transactionOn,
          kind: f.kind,
          category: f.category,
          amount: f.amount.toString(),
          currency: f.currency,
          description: String(d.description ?? ''),
          externalRef: f.externalRef,
        };
      })), financeEntries.length);

      addFile('CPIE-Hesaplamalari.xlsx', await buildXlsxBuffer('CPIE', [
        { key: 'id', header: 'Hesaplama No' },
        { key: 'tripId', header: 'Sefer No' },
        { key: 'currency', header: 'Para Birimi' },
        { key: 'expectedRevenue', header: 'Tahmini Gelir' },
        { key: 'totalEstimatedCost', header: 'Tahmini Toplam Maliyet' },
        { key: 'estimatedMargin', header: 'Tahmini Marj' },
        { key: 'createdAt', header: 'Tarih' },
      ], estimates.map(e => {
        const rec = e as unknown as Record<string, unknown>;
        return {
          id: e.id,
          tripId: rec.tripId ?? '',
          currency: rec.currency ?? 'EUR',
          expectedRevenue: String(rec.expectedRevenue ?? ''),
          totalEstimatedCost: String(rec.totalEstimatedCost ?? ''),
          estimatedMargin: String(rec.estimatedMargin ?? ''),
          createdAt: e.createdAt,
        };
      })), estimates.length);

      const pdfBuf = await buildSubscriptionPdfBuffer(org.name, billingEntries.map(b => {
        const rec = b as unknown as Record<string, unknown>;
        return {
          createdAt: b.createdAt,
          kind: String(rec.kind ?? 'ENTRY'),
          plan: rec.plan ? String(rec.plan) : null,
          note: rec.note ? String(rec.note) : null,
          amountMinor: typeof rec.amountMinor === 'number' ? rec.amountMinor : null,
          currency: rec.currency ? String(rec.currency) : null,
        };
      }));
      addFile('Abonelik-Gecmisi.pdf', pdfBuf, billingEntries.length);

      for (const doc of documents) {
        const v = doc.versions[0];
        if (!v) continue;
        if (v.quarantined || v.scanStatus !== 'CLEAN' || !v.storageKey.startsWith(`org/${organizationId}/`)) {
          excludedDocuments.push({ documentId: doc.id, reason: 'QUARANTINED_OR_UNSCANNED' });
          continue;
        }
        try {
          if (v.sizeBytes > remaining || v.sizeBytes > 10 * 1024 * 1024) throw new Error('EXPORT_LIMIT');
          const docBytes = await this.storage.get(v.storageKey);
          if (docBytes.length !== v.sizeBytes || sha256(docBytes) !== v.contentHash
            || !validateFileMagicBytes(docBytes, v.mimeType).valid) throw new Error('DOCUMENT_INTEGRITY');
          const safeName = safeAttachmentName(v.originalFileName, v.mimeType);
          addFile(`Belgeler/${doc.category}-${doc.id}-${safeName}`, docBytes);
        } catch {
          excludedDocuments.push({ documentId: doc.id, reason: 'FILE_UNAVAILABLE' });
        }
      }

      const manifest: DataExportManifest = {
        version: '1.0',
        organizationId,
        exportedAt: new Date().toISOString(),
        expiresAt: job.expiresAt.toISOString(),
        files,
        excludedDocuments,
        notices: [EXPORT_RETENTION_NOTICE],
      };
      addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));

      const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      const fileName = `freightos-disa-aktarim-${organizationId.slice(0, 8)}-${job.id.slice(0, 8)}.zip`;
      await requireRequester(this.db);
      await this.storage.put(storageKey, zipBuf, 'application/zip');
      writtenToStorage = true;

      const committed = await this.db.$transaction(async tx => {
        await requireRequester(tx);
        const finalized = await tx.dataExportJob.updateMany({
          where: { id: job.id, organizationId, status: 'PROCESSING', attempts: expectedAttempt },
          data: {
            status: 'READY',
            storageKey,
            fileName,
            sizeBytes: zipBuf.byteLength,
            contentHash: sha256(zipBuf),
            manifest: manifest as unknown as Prisma.InputJsonObject,
            readyAt: new Date(),
            errorDetail: null,
          },
        });
        if (finalized.count === 0) return false;
        const storageUnit = this.config
          ? resolveConfiguredUnitCost(this.config.providerUnitCosts, 'storage')
          : { rateMinor: null, currency: null, configured: false };
        await recordMeterEvent(tx, {
          organizationId,
          userId: job.requestedById,
          idempotencyKey: `meter:storage:export:${job.id}`,
          category: 'storage',
          units: Number((zipBuf.byteLength / (1024 * 1024)).toFixed(4)),
          unitLabel: 'MB',
          rateMinor: storageUnit.rateMinor,
          currency: storageUnit.currency,
          basis: 'measured',
          source: 'data-portability-export-zip',
          sourceDate: new Date().toISOString(),
          isSharedOverhead: false,
        });
        const eventId = randomUUID();
        await writeAudit(tx, {
          action: 'DATA_EXPORT_READY',
          requestId: eventId,
          organizationId,
          actorId: job.requestedById,
          resourceId: job.id,
        });
        return true;
      });
      if (!committed) {
        // Fenced out by a newer reclaiming worker: discard this stale attempt's archive.
        await this.storage.delete(storageKey).catch(() => undefined);
      }
    } catch (err) {
      let detail = err === revoked ? 'EXPORT_ACCESS_REVOKED' : 'EXPORT_ERROR';
      // Only this worker owns the path while PROCESSING. A failed final
      // membership check rolls back publication before cleanup and retry.
      if (writtenToStorage && err === revoked) {
        try {
          await this.storage.delete(storageKey);
        } catch {
          detail = 'EXPORT_REVOKED_CLEANUP_REQUIRED';
        }
      }
      let canDeleteArchive = writtenToStorage && err !== revoked;
      try {
        await this.db.$transaction(async tx => {
          const failed = await tx.dataExportJob.updateMany({
            where: { id: job.id, organizationId, status: 'PROCESSING', attempts: expectedAttempt },
            data: { status: 'FAILED', errorDetail: detail },
          });
          if (failed.count === 0) {
            const currentRow = await tx.dataExportJob.findFirst({
              where: { id: job.id, organizationId },
              select: { status: true, storageKey: true },
            });
            if (currentRow?.status === 'READY' && currentRow.storageKey === storageKey) {
              canDeleteArchive = false;
            }
            return;
          }
          await writeAudit(tx, {
            action: 'DATA_EXPORT_FAILED',
            requestId: randomUUID(),
            organizationId,
            actorId: job.requestedById,
            resourceId: job.id,
          });
        });
      } catch {
        // DB unreachable: keep archive rather than risking deletion of an ambiguously committed READY object.
        canDeleteArchive = false;
      }
      if (canDeleteArchive) {
        await this.storage.delete(storageKey).catch(() => undefined);
      }
    }
  }

  async downloadExport(request: ApiRequest, jobId: string, response: Response) {
    const organizationId = request.scope!.organizationId;
    const job = await this.db.dataExportJob.findFirst({ where: { id: jobId, organizationId } });
    const prefix = `org/${organizationId}/exports/${jobId}`;
    if (!job || !job.fileName || (job.storageKey !== `${prefix}.zip`
      && job.storageKey !== `${prefix}-a${job.attempts}.zip`)) {
      throw new NotFoundException();
    }
    if (job.status !== 'READY') {
      operationConflict('EXPORT_NOT_READY', 'Dışa aktarma arşivi henüz hazır değil.');
    }
    if (job.expiresAt.getTime() <= Date.now()) {
      operationConflict('EXPORT_EXPIRED', 'Dışa aktarma arşivinin indirme süresi dolmuş.');
    }
    const bytes = await this.storage.get(job.storageKey);
    if (bytes.length !== job.sizeBytes || sha256(bytes) !== job.contentHash) {
      await this.audit.denied(request, jobId);
      throw new ForbiddenException({ code: 'EXPORT_INTEGRITY_FAILED' });
    }
    await this.store.write(request, 'team', async tx => {
      await tx.dataExportJob.update({
        where: { id: job.id, organizationId, status: 'READY', contentHash: job.contentHash,
          expiresAt: { gt: new Date() } },
        data: { downloadedAt: new Date(), downloadCount: { increment: 1 } },
      });
      await this.audit.record(request, 'DATA_EXPORT_DOWNLOADED', { resourceId: job.id }, tx);
    });
    response.setHeader('Content-Type', 'application/zip');
    response.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(bytes);
  }
}

@Controller('data-portability')
class DataPortabilityController {
  constructor(private readonly service: DataPortabilityService) {}

  @Get('templates/:dataset')
  @OrganizationAccess('dispatch')
  async downloadTemplate(
    @Param('dataset', new SchemaPipe(importDatasetKindSchema)) dataset: ImportDatasetKind,
    @Res() response: Response,
  ) {
    const { buffer, fileName } = await this.service.getTemplate(dataset);
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    response.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(buffer);
  }

  @Get('customers')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: customerRecordViewSchema.array() })
  listCustomers(@Req() req: ApiRequest) {
    return this.service.listCustomers(req);
  }

  @Get('imports')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: dataImportJobViewSchema.array() })
  listImports(@Req() req: ApiRequest) {
    return this.service.listImports(req);
  }

  @Get('imports/:id')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: dataImportJobViewSchema })
  getImport(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.service.getImport(req, id);
  }

  @Post('imports/preview')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, body: importPreviewRequestSchema, result: dataImportJobViewSchema, status: 201 })
  previewImport(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(importPreviewRequestSchema)) input: z.infer<typeof importPreviewRequestSchema>,
  ) {
    return this.service.previewImport(req, input);
  }

  @Post('imports/:id/commit')
  @OrganizationAccess('dispatch')
  @Contract({ auth: true, scoped: true, result: dataImportJobViewSchema })
  commitImport(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.service.commitImport(req, id);
  }

  @Get('exports')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, result: dataExportJobViewSchema.array() })
  listExports(@Req() req: ApiRequest) {
    return this.service.listExports(req);
  }

  @Get('exports/:id')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, result: dataExportJobViewSchema })
  getExport(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.service.getExport(req, id);
  }

  @Post('exports')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, body: createDataExportJobSchema, result: dataExportJobViewSchema, status: 201 })
  createExport(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(createDataExportJobSchema)) input: z.infer<typeof createDataExportJobSchema>,
  ) {
    return this.service.createExportJob(req, input);
  }

  @Post('exports/:id/retry')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, result: dataExportJobViewSchema })
  retryExport(@Req() req: ApiRequest, @Param('id', new SchemaPipe(z.uuid())) id: string) {
    return this.service.retryExportJob(req, id);
  }

  @Get('exports/:id/download')
  @OrganizationAccess('team')
  downloadExport(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(z.uuid())) id: string,
    @Res() response: Response,
  ) {
    return this.service.downloadExport(req, id, response);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, OperationsStoreModule, AuditLogsModule],
  controllers: [DataPortabilityController],
  providers: [DataPortabilityService],
  exports: [DataPortabilityService],
})
export class DataPortabilityModule {}
