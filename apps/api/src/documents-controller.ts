import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import {
  addWaitDisputeEventInputSchema,
  amendCmrInputSchema,
  anonymizeDocumentInputSchema,
  approveExtractionInputSchema,
  cancelCmrInputSchema,
  cmrDocumentViewSchema,
  createCmrFromTripInputSchema,
  createCmrInputSchema,
  createCustomerTrackingLinkInputSchema,
  createDocumentInvoiceInputSchema,
  createDocumentInputSchema,
  createDocumentShareInputSchema,
  createDocumentVersionInputSchema,
  createEpodInputSchema,
  createRequirementRuleInputSchema,
  createWaitDisputeInputSchema,
  customerTrackingCreateResponseSchema,
  customerTrackingLinkViewSchema,
  customerTrackingPublicViewSchema,
  documentCreateResponseSchema,
  documentDownloadTokenResponseSchema,
  documentExtractionJobViewSchema,
  documentInvoicePaymentRefundViewSchema,
  documentInvoiceViewSchema,
  documentLinkInputSchema,
  documentLinkViewSchema,
  documentQuerySchema,
  documentRequirementRuleViewSchema,
  documentRetentionPolicyInputSchema,
  documentRetentionPolicyViewSchema,
  documentShareViewSchema,
  documentUploadResponseSchema,
  documentVerificationInputSchema,
  documentViewSchema,
  epodRecordViewSchema,
  estimatedVsActualComparisonSchema,
  evaluateRequirementsInputSchema,
  idSchema,
  issueCmrInputSchema,
  quarantineReleaseInputSchema,
  reconcileInvoiceInputSchema,
  recordInvoicePaymentInputSchema,
  recordInvoicePaymentRefundInputSchema,
  requirementsEvaluationResultSchema,
  resolveLegacyPaymentInputSchema,
  signCmrInputSchema,
  startExtractionInputSchema,
  updateWaitDisputeStatusInputSchema,
  verifyEpodInputSchema,
  voidInvoiceInputSchema,
  waitDisputeCaseViewSchema,
  type AddWaitDisputeEventInput,
  type AmendCmrInput,
  type AnonymizeDocumentInput,
  type ApproveExtractionInput,
  type CancelCmrInput,
  type CreateCmrFromTripInput,
  type CreateCmrInput,
  type CreateCustomerTrackingLinkInput,
  type CreateDocumentInput,
  type CreateDocumentInvoiceInput,
  type CreateDocumentShareInput,
  type CreateDocumentVersionInput,
  type CreateEpodInput,
  type CreateRequirementRuleInput,
  type CreateWaitDisputeInput,
  type DocumentLinkInput,
  type DocumentQuery,
  type DocumentRetentionPolicyInput,
  type DocumentVerificationInput,
  type EvaluateRequirementsInput,
  type IssueCmrInput,
  type QuarantineReleaseInput,
  type ReconcileInvoiceInput,
  type RecordInvoicePaymentInput,
  type RecordInvoicePaymentRefundInput,
  type ResolveLegacyPaymentInput,
  type SignCmrInput,
  type StartExtractionInput,
  type UpdateWaitDisputeStatusInput,
  type VerifyEpodInput,
  type VoidInvoiceInput,
} from '@freightos/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { SensitiveRead, SessionGuard } from './auth';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { CmrService } from './cmr';
import { ConfigModule } from './config';
import { DocumentReconciliationService } from './document-reconciliation';
import { DocumentRequirementsService } from './document-requirements';
import { DocumentsService, sanitizeDownloadFileName } from './documents';
import { EpodService } from './epod';
import { DocumentExtractionProvider } from './extraction-provider';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { OperationsStoreModule } from './operations-store';
import {
  ClamAvDaemonScanner,
  ClamAvLocalScanner,
  LocalPrivateStorageProvider,
  S3CompatibleStorageProvider,
  UnconfiguredMalwareScanner,
} from './storage-provider';
import { WaitDisputesService } from './wait-disputes';

const scoped = { auth: true, scoped: true };
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const Id = () => Param('id', new SchemaPipe(idSchema));

const downloadTokenRequestSchema = z.strictObject({
  versionId: idSchema.optional(),
}).optional().default({});

const postWaitFeeInputSchema = z.strictObject({
  direction: z.enum(['RECEIVABLE', 'PAYABLE']).default('RECEIVABLE'),
  transactionOn: z.iso.date().optional(),
}).optional().default({ direction: 'RECEIVABLE' });

const optionalTripQuerySchema = z.strictObject({
  tripId: idSchema.optional(),
});

const trackingLookup = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{32}$/) });
const rawTokenSchema = z.string().trim().min(16).max(200);

@ApiTags('Belgeler')
@Controller('documents')
class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly reconciliation: DocumentReconciliationService,
  ) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, query: documentQuerySchema })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(documentQuerySchema)) query: DocumentQuery) {
    return this.documents.listDocuments(request, query);
  }

  @Get('retention-policies')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: z.array(documentRetentionPolicyViewSchema) })
  listRetentionPolicies(@Req() request: ApiRequest) {
    return this.documents.listRetentionPolicies(request);
  }

  @Post('retention-policies')
  @HttpCode(200)
  @OrganizationAccess('documents-anonymize')
  @Contract({
    ...scoped,
    body: documentRetentionPolicyInputSchema,
    result: documentRetentionPolicyViewSchema,
    errors: [409, 413, 415],
  })
  upsertRetentionPolicy(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(documentRetentionPolicyInputSchema)) input: DocumentRetentionPolicyInput,
  ) {
    return this.documents.upsertRetentionPolicy(request, input);
  }

  @Get('download/:token')
  @SensitiveRead()
  @UseGuards(SessionGuard)
  @Contract({ auth: true, errors: [403, 404, 409] })
  async downloadByToken(
    @Req() request: ApiRequest,
    @Param('token', new SchemaPipe(rawTokenSchema)) token: string,
    @Res() response: Response,
  ) {
    const file = await this.documents.downloadByToken(request, token);
    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFileName(file.fileName)}"`);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).send(file.bytes);
  }

  @Post('extractions/:jobId/approve')
  @HttpCode(200)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    body: approveExtractionInputSchema,
    result: documentExtractionJobViewSchema,
    errors: [409, 413, 415],
  })
  approveExtraction(
    @Req() request: ApiRequest,
    @Param('jobId', new SchemaPipe(idSchema)) jobId: string,
    @Body(new SchemaPipe(approveExtractionInputSchema)) input: ApproveExtractionInput,
  ) {
    return this.reconciliation.approveExtraction(request, jobId, input);
  }

  @Post()
  @OrganizationAccess('delivery-proof')
  @Contract({
    ...scoped,
    status: 201,
    body: createDocumentInputSchema,
    result: documentCreateResponseSchema,
    errors: [409, 413, 415],
  })
  create(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createDocumentInputSchema)) input: CreateDocumentInput,
  ) {
    return this.documents.createDocument(request, input);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: documentViewSchema })
  get(@Req() request: ApiRequest, @Id() id: string) {
    return this.documents.getDocument(request, id);
  }

  @Post(':id/versions')
  @ApiParam(idParam)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    status: 201,
    body: createDocumentVersionInputSchema,
    result: documentCreateResponseSchema,
    errors: [409, 413, 415],
  })
  createVersion(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(createDocumentVersionInputSchema)) input: CreateDocumentVersionInput,
  ) {
    return this.documents.createVersion(request, id, input);
  }

  @Post(':id/versions/:versionId/upload')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('delivery-proof')
  @Contract({ ...scoped, result: documentUploadResponseSchema, errors: [409, 413, 415] })
  uploadVersion(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('versionId', new SchemaPipe(idSchema)) versionId: string,
  ) {
    if (!Buffer.isBuffer(request.body) && !(request.body instanceof Uint8Array)) {
      throw new BadRequestException({ fields: ['body'] });
    }
    return this.documents.uploadVersion(request, id, versionId, request.body, request.get('content-type'));
  }

  @Post(':id/versions/:versionId/quarantine-release')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('documents-quarantine-release')
  @Contract({
    ...scoped,
    body: quarantineReleaseInputSchema,
    errors: [409, 413, 415],
  })
  releaseQuarantine(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('versionId', new SchemaPipe(idSchema)) versionId: string,
    @Body(new SchemaPipe(quarantineReleaseInputSchema)) input: QuarantineReleaseInput,
  ) {
    return this.documents.releaseQuarantine(request, id, versionId, input);
  }

  @Post(':id/verify')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('documents-verify')
  @Contract({
    ...scoped,
    body: documentVerificationInputSchema,
    result: documentViewSchema,
    errors: [409, 413, 415],
  })
  verify(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(documentVerificationInputSchema)) input: DocumentVerificationInput,
  ) {
    return this.documents.verifyDocument(request, id, input);
  }

  @Post(':id/links')
  @ApiParam(idParam)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    status: 201,
    body: documentLinkInputSchema,
    result: documentLinkViewSchema,
    errors: [409, 413, 415],
  })
  addLink(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(documentLinkInputSchema)) input: DocumentLinkInput,
  ) {
    return this.documents.addLink(request, id, input);
  }

  @Post(':id/shares')
  @ApiParam(idParam)
  @OrganizationAccess('documents-share')
  @Contract({
    ...scoped,
    status: 201,
    body: createDocumentShareInputSchema,
    result: documentShareViewSchema,
    errors: [409, 413, 415],
  })
  createShare(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(createDocumentShareInputSchema)) input: CreateDocumentShareInput,
  ) {
    return this.documents.createShare(request, id, input);
  }

  @Post(':id/shares/:shareId/revoke')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('documents-share')
  @Contract({ ...scoped, result: documentShareViewSchema })
  revokeShare(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('shareId', new SchemaPipe(idSchema)) shareId: string,
  ) {
    return this.documents.revokeShare(request, id, shareId);
  }

  @Post(':id/download-token')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({
    ...scoped,
    status: 201,
    result: documentDownloadTokenResponseSchema,
    errors: [409, 413, 415],
  })
  issueDownloadToken(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(downloadTokenRequestSchema)) input: { versionId?: string },
  ) {
    return this.documents.issueDownloadToken(request, id, input?.versionId);
  }

  @Post(':id/anonymize')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('documents-anonymize')
  @Contract({
    ...scoped,
    body: anonymizeDocumentInputSchema,
    result: documentViewSchema,
    errors: [409, 413, 415],
  })
  anonymize(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(anonymizeDocumentInputSchema)) input: AnonymizeDocumentInput,
  ) {
    return this.documents.anonymizeDocument(request, id, input);
  }

  @Post(':id/extract')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    body: startExtractionInputSchema,
    result: documentExtractionJobViewSchema,
    errors: [409, 413, 415],
  })
  extract(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(startExtractionInputSchema)) input: StartExtractionInput,
  ) {
    return this.reconciliation.startExtraction(request, id, input);
  }

  @Get(':id/extractions')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: z.array(documentExtractionJobViewSchema) })
  getExtractions(@Req() request: ApiRequest, @Id() id: string) {
    return this.reconciliation.getExtractionsForDocument(request, id);
  }
}

@ApiTags('CMR / e-CMR')
@Controller('cmr')
class CmrController {
  constructor(private readonly cmr: CmrService) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, query: optionalTripQuerySchema, result: z.array(cmrDocumentViewSchema) })
  list(
    @Req() request: ApiRequest,
    @Query(new SchemaPipe(optionalTripQuerySchema)) query: { tripId?: string },
  ) {
    return this.cmr.listCmrs(request, query.tripId);
  }

  @Post()
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    status: 201,
    body: createCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  create(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createCmrInputSchema)) input: CreateCmrInput,
  ) {
    return this.cmr.createCmr(request, input);
  }

  @Post('from-trip/:tripId')
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    status: 201,
    body: createCmrFromTripInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  fromTrip(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
    @Body(new SchemaPipe(createCmrFromTripInputSchema)) input: CreateCmrFromTripInput,
  ) {
    return this.cmr.createCmrFromTrip(request, tripId, input);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: cmrDocumentViewSchema })
  get(@Req() request: ApiRequest, @Id() id: string) {
    return this.cmr.getCmr(request, id);
  }

  @Post(':id/issue')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: issueCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  issue(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(issueCmrInputSchema)) input: IssueCmrInput,
  ) {
    return this.cmr.issueCmr(request, id, input);
  }

  @Patch(':id')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: amendCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  patch(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(amendCmrInputSchema)) input: AmendCmrInput,
  ) {
    return this.cmr.amendCmr(request, id, input);
  }

  @Post(':id/amend')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: amendCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  amend(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(amendCmrInputSchema)) input: AmendCmrInput,
  ) {
    return this.cmr.amendCmr(request, id, input);
  }

  @Post(':id/cancel')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: cancelCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  cancel(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(cancelCmrInputSchema)) input: CancelCmrInput,
  ) {
    return this.cmr.cancelCmr(request, id, input);
  }

  @Post(':id/sign')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    body: signCmrInputSchema,
    result: cmrDocumentViewSchema,
    errors: [409, 413, 415],
  })
  sign(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(signCmrInputSchema)) input: SignCmrInput,
  ) {
    return this.cmr.signCmr(request, id, input);
  }

  @Get(':id/pdf')
  @SensitiveRead()
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped })
  async pdf(@Req() request: ApiRequest, @Id() id: string, @Res() response: Response) {
    const out = await this.cmr.exportPdf(request, id);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFileName(out.fileName)}"`);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).send(out.pdfBuffer);
  }
}

@ApiTags('ePOD')
@Controller('trips/:tripId/epod')
class EpodController {
  constructor(private readonly epod: EpodService) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: z.array(epodRecordViewSchema) })
  list(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
  ) {
    return this.epod.listTripEpods(request, tripId);
  }

  @Post()
  @OrganizationAccess('delivery-proof')
  @Contract({
    ...scoped,
    status: 201,
    body: createEpodInputSchema,
    result: epodRecordViewSchema,
    errors: [409, 413, 415],
  })
  record(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
    @Body(new SchemaPipe(createEpodInputSchema)) input: CreateEpodInput,
  ) {
    return this.epod.recordEpod(request, tripId, input);
  }

  @Patch(':epodId/verify')
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: verifyEpodInputSchema,
    result: epodRecordViewSchema,
    errors: [409, 413, 415],
  })
  verifyPatch(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
    @Param('epodId', new SchemaPipe(idSchema)) epodId: string,
    @Body(new SchemaPipe(verifyEpodInputSchema)) input: VerifyEpodInput,
  ) {
    return this.epod.verifyEpod(request, tripId, epodId, input);
  }

  @Post(':epodId/verify')
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: verifyEpodInputSchema,
    result: epodRecordViewSchema,
    errors: [409, 413, 415],
  })
  verifyPost(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
    @Param('epodId', new SchemaPipe(idSchema)) epodId: string,
    @Body(new SchemaPipe(verifyEpodInputSchema)) input: VerifyEpodInput,
  ) {
    return this.epod.verifyEpod(request, tripId, epodId, input);
  }
}

@ApiTags('Belge Gereksinimleri')
@Controller('document-requirements')
class DocumentRequirementsController {
  constructor(private readonly requirements: DocumentRequirementsService) {}

  @Get('rules')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: z.array(documentRequirementRuleViewSchema) })
  listRules(@Req() request: ApiRequest) {
    return this.requirements.listRules(request);
  }

  @Post('rules')
  @OrganizationAccess('documents-verify')
  @Contract({
    ...scoped,
    status: 201,
    body: createRequirementRuleInputSchema,
    result: documentRequirementRuleViewSchema,
    errors: [409, 413, 415],
  })
  createRule(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createRequirementRuleInputSchema)) input: CreateRequirementRuleInput,
  ) {
    return this.requirements.createRule(request, input);
  }

  @Post('evaluate')
  @HttpCode(200)
  @OrganizationAccess('read')
  @Contract({
    ...scoped,
    body: evaluateRequirementsInputSchema,
    result: requirementsEvaluationResultSchema,
    errors: [409, 413, 415],
  })
  evaluate(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(evaluateRequirementsInputSchema)) input: EvaluateRequirementsInput,
  ) {
    return this.requirements.evaluate(request, input);
  }
}

@ApiTags('Fatura Mutabakatı')
@Controller('finance/invoices')
class InvoiceReconciliationController {
  constructor(private readonly reconciliation: DocumentReconciliationService) {}

  @Get()
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: z.array(documentInvoiceViewSchema) })
  list(@Req() request: ApiRequest) {
    return this.reconciliation.listInvoices(request);
  }

  @Get('trips/:tripId/comparison')
  @OrganizationAccess('finance-read')
  @Contract({ ...scoped, result: estimatedVsActualComparisonSchema })
  comparison(
    @Req() request: ApiRequest,
    @Param('tripId', new SchemaPipe(idSchema)) tripId: string,
  ) {
    return this.reconciliation.getTripEstimatedVsActual(request, tripId);
  }

  @Post('reconcile')
  @OrganizationAccess('finance-cost')
  @Contract({
    ...scoped,
    status: 201,
    body: createDocumentInvoiceInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  createAndReconcile(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createDocumentInvoiceInputSchema)) input: CreateDocumentInvoiceInput,
  ) {
    return this.reconciliation.createAndReconcileInvoice(request, input);
  }

  @Post()
  @OrganizationAccess('finance-cost')
  @Contract({
    ...scoped,
    status: 201,
    body: createDocumentInvoiceInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  create(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createDocumentInvoiceInputSchema)) input: CreateDocumentInvoiceInput,
  ) {
    return this.reconciliation.createAndReconcileInvoice(request, input);
  }

  @Post(':id/reconcile')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-cost')
  @Contract({
    ...scoped,
    body: reconcileInvoiceInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  reconcileExisting(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(reconcileInvoiceInputSchema)) input: ReconcileInvoiceInput,
  ) {
    return this.reconciliation.reconcileExistingInvoice(request, id, input);
  }

  @Get(':id/payments')
  @ApiParam(idParam)
  @OrganizationAccess('finance-read')
  listPayments(@Req() request: ApiRequest, @Id() id: string) {
    return this.reconciliation.listInvoicePayments(request, id);
  }

  @Post(':id/payments')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-cost')
  @Contract({
    ...scoped,
    body: recordInvoicePaymentInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  recordPayment(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(recordInvoicePaymentInputSchema)) input: RecordInvoicePaymentInput,
  ) {
    return this.reconciliation.recordPayment(request, id, input);
  }

  @Patch(':id/payments/:paymentId/reversal')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  reversePayment(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('paymentId', new SchemaPipe(idSchema)) paymentId: string,
    @Body(new SchemaPipe(voidInvoiceInputSchema)) input: VoidInvoiceInput,
  ) {
    return this.reconciliation.reversePayment(request, id, paymentId, input.reason);
  }

  @Get(':id/payments/:paymentId/refunds')
  @ApiParam(idParam)
  @OrganizationAccess('finance-read')
  listPaymentRefunds(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('paymentId', new SchemaPipe(idSchema)) paymentId: string,
  ) {
    return this.reconciliation.listPaymentRefunds(request, id, paymentId);
  }

  @Post(':id/payments/:paymentId/refunds')
  @ApiParam(idParam)
  @HttpCode(201)
  @OrganizationAccess('finance-correct')
  @Contract({
    ...scoped,
    status: 201,
    body: recordInvoicePaymentRefundInputSchema,
    result: documentInvoicePaymentRefundViewSchema,
    errors: [409, 413, 415],
  })
  recordPaymentRefund(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Param('paymentId', new SchemaPipe(idSchema)) paymentId: string,
    @Body(new SchemaPipe(recordInvoicePaymentRefundInputSchema)) input: RecordInvoicePaymentRefundInput,
  ) {
    return this.reconciliation.recordPaymentRefund(request, id, paymentId, input);
  }

  @Post(':id/legacy-payments/resolve')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  @Contract({
    ...scoped,
    body: resolveLegacyPaymentInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  resolveLegacyPayment(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(resolveLegacyPaymentInputSchema)) input: ResolveLegacyPaymentInput,
  ) {
    return this.reconciliation.resolveLegacyPayment(request, id, input);
  }

  @Post(':id/void')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-correct')
  @Contract({
    ...scoped,
    body: voidInvoiceInputSchema,
    result: documentInvoiceViewSchema,
    errors: [409, 413, 415],
  })
  voidInvoice(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(voidInvoiceInputSchema)) input: VoidInvoiceInput,
  ) {
    return this.reconciliation.voidInvoice(request, id, input);
  }
}

@ApiTags('Bekleme Uyuşmazlıkları')
@Controller('wait-disputes')
class WaitDisputesController {
  constructor(private readonly disputes: WaitDisputesService) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, query: optionalTripQuerySchema, result: z.array(waitDisputeCaseViewSchema) })
  list(
    @Req() request: ApiRequest,
    @Query(new SchemaPipe(optionalTripQuerySchema)) query: { tripId?: string },
  ) {
    return this.disputes.listDisputes(request, query.tripId);
  }

  @Post()
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    status: 201,
    body: createWaitDisputeInputSchema,
    result: waitDisputeCaseViewSchema,
    errors: [409, 413, 415],
  })
  create(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createWaitDisputeInputSchema)) input: CreateWaitDisputeInput,
  ) {
    return this.disputes.createDispute(request, input);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: waitDisputeCaseViewSchema })
  get(@Req() request: ApiRequest, @Id() id: string) {
    return this.disputes.getDispute(request, id);
  }

  @Post(':id/events')
  @ApiParam(idParam)
  @OrganizationAccess('write')
  @Contract({
    ...scoped,
    status: 201,
    body: addWaitDisputeEventInputSchema,
    result: waitDisputeCaseViewSchema,
    errors: [409, 413, 415],
  })
  addEvent(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(addWaitDisputeEventInputSchema)) input: AddWaitDisputeEventInput,
  ) {
    return this.disputes.addEvent(request, id, input);
  }

  @Patch(':id/status')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    body: updateWaitDisputeStatusInputSchema,
    result: waitDisputeCaseViewSchema,
    errors: [409, 413, 415],
  })
  updateStatus(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(updateWaitDisputeStatusInputSchema)) input: UpdateWaitDisputeStatusInput,
  ) {
    return this.disputes.updateStatus(request, id, input);
  }

  @Post(':id/post-fee')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('finance-revenue')
  @Contract({
    ...scoped,
    result: waitDisputeCaseViewSchema,
    errors: [409, 413, 415],
  })
  postFee(
    @Req() request: ApiRequest,
    @Id() id: string,
    @Body(new SchemaPipe(postWaitFeeInputSchema)) input: { direction: 'RECEIVABLE' | 'PAYABLE'; transactionOn?: string },
  ) {
    return this.disputes.postFeeToLedger(request, id, input);
  }
}

@ApiTags('Müşteri Takip Bağlantısı')
@Controller()
class TrackingController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('tracking-links')
  @OrganizationAccess('read')
  @Contract({ ...scoped, query: optionalTripQuerySchema, result: z.array(customerTrackingLinkViewSchema) })
  list(
    @Req() request: ApiRequest,
    @Query(new SchemaPipe(optionalTripQuerySchema)) query: { tripId?: string },
  ) {
    return this.documents.listTrackingLinks(request, query.tripId);
  }

  @Post('tracking')
  @OrganizationAccess('dispatch')
  @Contract({
    ...scoped,
    status: 201,
    body: createCustomerTrackingLinkInputSchema,
    result: customerTrackingCreateResponseSchema,
    errors: [409, 413, 415],
  })
  create(
    @Req() request: ApiRequest,
    @Body(new SchemaPipe(createCustomerTrackingLinkInputSchema)) input: CreateCustomerTrackingLinkInput,
  ) {
    return this.documents.createTrackingLink(request, input);
  }

  @Post('tracking/:id/revoke')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({ ...scoped, result: customerTrackingLinkViewSchema })
  revoke(@Req() request: ApiRequest, @Id() id: string) {
    return this.documents.revokeTrackingLink(request, id);
  }

  @Post('tracking/view')
  @HttpCode(200)
  @Contract({ body: trackingLookup, result: customerTrackingPublicViewSchema, errors: [400, 404] })
  lookup(@Body(new SchemaPipe(trackingLookup)) input: z.infer<typeof trackingLookup>) {
    return this.documents.getPublicTrackingView(input.token);
  }

  // Existing issued links remain readable until expiry or revocation.
  @Get('tracking/:token')
  @Contract({ result: customerTrackingPublicViewSchema, errors: [404] })
  publicView(@Param('token', new SchemaPipe(rawTokenSchema)) token: string) {
    return this.documents.getPublicTrackingView(token);
  }
}

@Module({
  imports: [ConfigModule, OperationsStoreModule, AuthorizationModule],
  controllers: [
    DocumentsController,
    CmrController,
    EpodController,
    DocumentRequirementsController,
    InvoiceReconciliationController,
    WaitDisputesController,
    TrackingController,
  ],
  providers: [
    LocalPrivateStorageProvider,
    S3CompatibleStorageProvider,
    UnconfiguredMalwareScanner,
    ClamAvLocalScanner,
    ClamAvDaemonScanner,
    DocumentExtractionProvider,
    DocumentsService,
    CmrService,
    EpodService,
    DocumentRequirementsService,
    DocumentReconciliationService,
    WaitDisputesService,
  ],
  exports: [
    DocumentsService,
    CmrService,
    EpodService,
    DocumentRequirementsService,
    DocumentReconciliationService,
    WaitDisputesService,
    LocalPrivateStorageProvider,
    S3CompatibleStorageProvider,
  ],
})
export class DocumentsModule {}
