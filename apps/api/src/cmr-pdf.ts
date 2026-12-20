import type {
  CmrDocumentView,
  CmrParticulars,
  CmrRevisionView,
  ElectronicSignatureRecordView,
  Locale,
} from '@freightos/contracts';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';

export interface GenerateCmrPdfOptions {
  cmr: CmrDocumentView;
  revision: CmrRevisionView;
  signatures: readonly ElectronicSignatureRecordView[];
  redactCommercialAmounts: boolean;
}

const LABELS: Record<Locale, Record<string, string>> = {
  tr: {
    title: 'ULUSLARARASI KARAYOLU TAŞIMA SENEDİ (CMR / e-CMR)',
    cmrNo: 'CMR No',
    revision: 'Revizyon',
    status: 'Durum',
    legalStatus: 'Hukuki Geçerlilik',
    box1: '1. Gönderen (Consignor) · Art. 6(1)(b)',
    box2: '2. Alıcı (Consignee) · Art. 6(1)(e)',
    box3: '3. Yükleme Yeri/Tarihi ve Teslim Yeri · Art. 6(1)(d)',
    box4: '4. Düzenleme Yeri ve Tarihi · Art. 6(1)(a)',
    box5: '5. Ekli Belgeler · Art. 6(2)',
    box6: '6–9. Eşyanın Cinsi, Ambalaj, Kap Adedi, İşaretler, Brüt Ağırlık · Art. 6(1)(f–h)',
    box10: '10. Tehlikeli Madde (ADR) · Art. 6(2)',
    box11: '11. Taşıyıcı (Carrier) ve Araç Bilgisi · Art. 6(1)(c)',
    box13: '13. Gümrük ve Resmi İşlem Talimatları · Art. 6(1)(j)',
    box14: '14. Taşıma Ücretleri, Ödeme ve Beyan Değerleri · Art. 6(1)(i)',
    box15: '15. Özel Anlaşmalar ve Aktarma Koşulu',
    box16: '16. Çekinceler ve Gözlemler (Reservations)',
    box17: '17. CMR Sözleşmesi Öncelik Hükmü · Art. 6(1)(k)',
    box18: '18. Elektronik İmzalar ve Onay Kayıtları',
    paramountText: 'Bu taşıma, aksine herhangi bir hüküm bulunmasına bakılmaksızın, Karayoluyla Uluslararası Eşya Taşıma Sözleşmesine İlişkin Cenevre Sözleşmesi (CMR) hükümlerine tabidir.',
    redacted: '[REDACTED]',
    noSignatures: 'Bu revizyon üzerinde henüz imza kaydı yok.',
    watermarkDraft: 'TASLAK · DRAFT — HUKUKİ e-CMR DEĞİLDİR',
    watermarkCancelled: 'İPTAL EDİLDİ · CANCELLED',
    agreedFreight: 'Anlaşılan Navlun',
    cod: 'Teslimde Ödeme (COD)',
    declaredValue: 'Beyan Edilen Değer',
    chargesTerms: 'Taşıma Ücret Koşulları',
    weight: 'Brüt Ağırlık',
    volume: 'Hacim',
    packages: 'Kap Adedi',
    marks: 'İşaret ve Numaralar',
    plateTractor: 'Çekici / Araç Plakası',
    plateTrailer: 'Treyler Plakası',
    driver: 'Sürücü',
    art5: 'e-CMR Madde 5 Usul Mutabakatı',
  },
  en: {
    title: 'INTERNATIONAL CONSIGNMENT NOTE (CMR / e-CMR)',
    cmrNo: 'CMR No',
    revision: 'Revision',
    status: 'Status',
    legalStatus: 'Legal Validity',
    box1: '1. Sender (Consignor) · Art. 6(1)(b)',
    box2: '2. Consignee · Art. 6(1)(e)',
    box3: '3. Place/Date of Taking Over & Delivery Place · Art. 6(1)(d)',
    box4: '4. Place and Date of Issue · Art. 6(1)(a)',
    box5: '5. Documents Attached · Art. 6(2)',
    box6: '6–9. Nature of Goods, Packing, Packages, Marks, Gross Weight · Art. 6(1)(f–h)',
    box10: '10. Dangerous Goods (ADR) · Art. 6(2)',
    box11: '11. Carrier & Vehicle Information · Art. 6(1)(c)',
    box13: '13. Customs and Other Formalities Instructions · Art. 6(1)(j)',
    box14: '14. Carriage Charges, Terms & Declared Values · Art. 6(1)(i)',
    box15: '15. Special Agreements & Transshipment',
    box16: '16. Carrier / Consignee Reservations and Observations',
    box17: '17. CMR Convention Paramount Clause · Art. 6(1)(k)',
    box18: '18. Electronic Signatures & Approval Records',
    paramountText: 'This carriage is subject, notwithstanding any clause to the contrary, to the Convention on the Contract for the International Carriage of Goods by Road (CMR).',
    redacted: '[REDACTED]',
    noSignatures: 'No signature records on this revision yet.',
    watermarkDraft: 'DRAFT — NOT LEGALLY VALID e-CMR',
    watermarkCancelled: 'CANCELLED',
    agreedFreight: 'Agreed Freight',
    cod: 'Cash on Delivery (COD)',
    declaredValue: 'Declared Value',
    chargesTerms: 'Charges & Terms',
    weight: 'Gross Weight',
    volume: 'Volume',
    packages: 'Packages',
    marks: 'Marks & Numbers',
    plateTractor: 'Tractor / Vehicle Plate',
    plateTrailer: 'Trailer Plate',
    driver: 'Driver',
    art5: 'e-CMR Art. 5 Procedure Agreement',
  },
  de: {
    title: 'INTERNATIONALER FRACHTBRIEF (CMR / e-CMR)',
    cmrNo: 'CMR-Nr.',
    revision: 'Revision',
    status: 'Status',
    legalStatus: 'Rechtsgültigkeit',
    box1: '1. Absender (Consignor) · Art. 6(1)(b)',
    box2: '2. Empfänger (Consignee) · Art. 6(1)(e)',
    box3: '3. Übernahmeort/-datum und Auslieferungsort · Art. 6(1)(d)',
    box4: '4. Ausstellungsort und -datum · Art. 6(1)(a)',
    box5: '5. Beigefügte Dokumente · Art. 6(2)',
    box6: '6–9. Art des Gutes, Verpackung, Anzahl, Zeichen, Bruttogewicht · Art. 6(1)(f–h)',
    box10: '10. Gefahrgut (ADR) · Art. 6(2)',
    box11: '11. Frachtführer (Carrier) & Fahrzeug · Art. 6(1)(c)',
    box13: '13. Zoll- und sonstige behördliche Anweisungen · Art. 6(1)(j)',
    box14: '14. Frachtkosten, Bedingungen & Wertangaben · Art. 6(1)(i)',
    box15: '15. Besondere Vereinbarungen & Umladeverbot',
    box16: '16. Vorbehalte und Bemerkungen',
    box17: '17. CMR-Vorrangklausel · Art. 6(1)(k)',
    box18: '18. Elektronische Signaturen & Genehmigungen',
    paramountText: 'Diese Beförderung unterliegt trotz einer gegenteiligen Abmachung den Bestimmungen des Übereinkommens über den Beförderungsvertrag im internationalen Straßengüterverkehr (CMR).',
    redacted: '[REDACTED]',
    noSignatures: 'Noch keine Signaturdatensätze für diese Revision.',
    watermarkDraft: 'ENTWURF · DRAFT — KEIN RECHTSGÜLTIGER e-CMR',
    watermarkCancelled: 'STORNIERT · CANCELLED',
    agreedFreight: 'Vereinbarte Fracht',
    cod: 'Nachnahme (COD)',
    declaredValue: 'Deklarierter Wert',
    chargesTerms: 'Kostenbedingungen',
    weight: 'Bruttogewicht',
    volume: 'Volumen',
    packages: 'Packstücke',
    marks: 'Zeichen & Nummern',
    plateTractor: 'Zugmaschine / Kennzeichen',
    plateTrailer: 'Anhängerkennzeichen',
    driver: 'Fahrer',
    art5: 'e-CMR Art. 5 Verfahrensvereinbarung',
  },
};

export const BUNDLED_FONT_LICENSE_INFO = {
  filename: 'Geist-Regular.ttf',
  family: 'Geist Regular 1.800',
  license: 'SIL Open Font License 1.1 (OFL-1.1)',
  copyright: 'Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)',
} as const;

export function resolveBundledFontPath(): string {
  const candidates = [
    resolve(__dirname, '../assets/fonts/Geist-Regular.ttf'),
    resolve(__dirname, '../../assets/fonts/Geist-Regular.ttf'),
    resolve(process.cwd(), 'assets/fonts/Geist-Regular.ttf'),
    resolve(process.cwd(), 'apps/api/assets/fonts/Geist-Regular.ttf'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('BUNDLED_UNICODE_FONT_NOT_FOUND:Geist-Regular.ttf');
}

function formatParty(p: CmrParticulars['consignor']): string {
  const parts = [
    p.name,
    p.address,
    [p.postalCode, p.city, p.country].filter(Boolean).join(' '),
    p.taxOrRegNo ? `Tax/Reg: ${p.taxOrRegNo}` : '',
    p.contact ? `Contact: ${p.contact}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' | ') : '—';
}

export async function generateCmrPdf(options: GenerateCmrPdfOptions): Promise<Buffer> {
  const { cmr, revision, signatures, redactCommercialAmounts } = options;
  const p = revision.particulars;
  const l = LABELS[cmr.locale] ?? LABELS.en;
  const fontPath = resolveBundledFontPath();

  return new Promise<Buffer>((resolvePdf, rejectPdf) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      info: {
        Title: `CMR ${cmr.cmrNumber} (rev ${revision.revisionNumber})`,
        Author: 'FreightOS',
        Subject: 'UNECE CMR / e-CMR Consignment Note',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    doc.on('end', () => resolvePdf(Buffer.concat(chunks)));
    doc.on('error', err => rejectPdf(err));

    doc.registerFont('Geist', fontPath);
    doc.font('Geist');

    const drawWatermarkIfNeeded = () => {
      if (cmr.status !== 'DRAFT' && cmr.status !== 'CANCELLED') return;
      doc.save();
      doc.opacity(0.16);
      doc.fillColor('#b91c1c');
      doc.fontSize(26);
      doc.rotate(-30, { origin: [300, 420] });
      doc.text(
        cmr.status === 'DRAFT' ? l.watermarkDraft : l.watermarkCancelled,
        60,
        400,
        { align: 'center', width: 480 },
      );
      doc.restore();
      doc.fillColor('#111827');
      doc.opacity(1);
    };

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > doc.page.height - 44) {
        doc.addPage();
        doc.font('Geist');
        drawWatermarkIfNeeded();
      }
    };

    const writeBox = (heading: string, bodyLines: string[]) => {
      const content = bodyLines.filter(Boolean).join('\n') || '—';
      doc.fontSize(8.5);
      const headingH = doc.heightOfString(heading, { width: 510 });
      doc.fontSize(9.5);
      const bodyH = doc.heightOfString(content, { width: 510 });
      const totalH = headingH + bodyH + 16;
      ensureSpace(totalH + 6);

      const startY = doc.y;
      doc
        .rect(36, startY, 523, totalH)
        .strokeColor('#cbd5e1')
        .lineWidth(0.75)
        .stroke();

      doc.fillColor('#334155').fontSize(8.5).text(heading, 42, startY + 5, { width: 510 });
      doc.fillColor('#0f172a').fontSize(9.5).text(content, 42, startY + 5 + headingH + 2, { width: 510 });
      doc.y = startY + totalH + 5;
    };

    drawWatermarkIfNeeded();

    // Title Banner
    doc.fillColor('#0f172a').fontSize(13).text(l.title, { width: 523 });
    doc.moveDown(0.2);
    doc.fillColor('#334155').fontSize(9).text(
      `${l.cmrNo}: ${cmr.cmrNumber}   |   ${l.revision}: #${revision.revisionNumber}   |   ${l.status}: ${cmr.status}   |   ${l.legalStatus}: ${cmr.legalValidityStatus}`,
      { width: 523 },
    );
    doc.fontSize(8).fillColor('#475569').text(
      `Route: ${cmr.originCountry} -> ${cmr.destinationCountry}   |   ${l.art5}: ${cmr.art5ProcedureAgreed ? 'YES' : 'NO'}   |   Revision Hash: ${revision.contentHash.slice(0, 16)}`,
      { width: 523 },
    );
    doc.moveDown(0.5);

    writeBox(l.box1, [formatParty(p.consignor)]);
    writeBox(l.box2, [formatParty(p.consignee)]);
    writeBox(l.box3, [
      `Taking over: ${p.placeOfTakingOver || '—'} (${p.dateOfTakingOver || '—'})`,
      `Delivery: ${p.placeOfDelivery || '—'}`,
    ]);
    writeBox(l.box4, [`${p.placeOfIssue || '—'} · ${p.dateOfIssue || '—'}`]);
    writeBox(l.box5, [p.attachedDocumentsList.length > 0 ? p.attachedDocumentsList.join(', ') : '—']);
    writeBox(l.box6, [
      p.goodsNatureAndMethodOfPacking || '—',
      `${l.packages}: ${p.numberOfPackages ?? '—'}   |   ${l.marks}: ${p.marksAndNumbers || '—'}`,
      `${l.weight}: ${p.grossWeightKg !== null ? `${p.grossWeightKg} kg` : '—'}   |   ${l.volume}: ${p.volumeM3 !== null && p.volumeM3 !== undefined ? `${p.volumeM3} m³` : '—'}`,
    ]);
    writeBox(l.box10, [
      p.dangerousGoods.isDangerousGoods
        ? `ADR: YES | Class ${p.dangerousGoods.adrClass ?? '—'} | UN ${p.dangerousGoods.unNumber ?? '—'} | ${p.dangerousGoods.properShippingName ?? '—'} | PG ${p.dangerousGoods.packingGroup ?? '—'} | Tunnel ${p.dangerousGoods.tunnelCode ?? '—'}`
        : 'ADR: NO',
    ]);
    writeBox(l.box11, [
      formatParty(p.carrier),
      `${l.plateTractor}: ${p.vehicleRegistrationPlate ?? '—'}   |   ${l.plateTrailer}: ${p.trailerRegistrationPlate ?? '—'}   |   ${l.driver}: ${p.driverName ?? '—'}`,
    ]);
    writeBox(l.box13, [p.customsAndFormalitiesInstructions || '—']);

    const chargesText = redactCommercialAmounts
      ? l.redacted
      : (p.carrierChargesAndTerms || '—');
    const agreedFreightText = redactCommercialAmounts
      ? l.redacted
      : (p.agreedFreightAmount ? `${p.agreedFreightAmount} ${p.agreedFreightCurrency ?? ''}` : '—');
    const codText = redactCommercialAmounts
      ? l.redacted
      : (p.cashOnDeliveryAmount ? `${p.cashOnDeliveryAmount} ${p.cashOnDeliveryCurrency ?? ''}` : '—');
    const declaredText = redactCommercialAmounts
      ? l.redacted
      : (p.declaredValueAmount ? `${p.declaredValueAmount} ${p.declaredValueCurrency ?? ''}` : '—');

    writeBox(l.box14, [
      `${l.chargesTerms}: ${chargesText}`,
      `${l.agreedFreight}: ${agreedFreightText}   |   ${l.cod}: ${codText}   |   ${l.declaredValue}: ${declaredText}`,
    ]);
    writeBox(l.box15, [
      p.specialAgreements || '—',
      `Transshipment prohibited: ${p.transshipmentProhibited ? 'YES' : 'NO'}   |   Delivery time limit: ${p.agreedDeliveryTimeLimit ?? '—'}`,
    ]);
    writeBox(l.box16, [p.reservationsAndObservations || '—']);
    writeBox(l.box17, [
      p.cmrConventionParamountStatement ? l.paramountText : 'CMR paramount statement NOT confirmed.',
    ]);

    const sigLines = signatures.length === 0
      ? [l.noSignatures]
      : signatures.map(s =>
          `[${s.signerPartyRole}] ${s.signerName} (${s.signerAuthority}) · ${s.signatureMethod} · ${s.providerVerificationStatus} · ${s.signedAtUtc} · hash:${s.targetContentHash.slice(0, 12)}`,
        );
    writeBox(l.box18, sigLines);

    doc.end();
  });
}
