import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';

function localIsoToday(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeNextMonthlyPaymentDate(
  joinIsoDate: string,
  monthsAhead = 1
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinIsoDate)) return '';
  const [yStr, mStr, dStr] = joinIsoDate.split('-');
  const joinYear = Number(yStr);
  const joinMonth = Number(mStr);
  const joinDay = Number(dStr);
  const totalMonths = joinYear * 12 + (joinMonth - 1) + monthsAhead;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(joinDay, maxDay);
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  BedDouble,
  Bell,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  CreditCard,
  DoorOpen,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Info,
  KeyRound,
  Mail,
  Maximize2,
  Minimize2,
  PauseCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdmissionsApiError,
  buildPublicActionUrl,
  type AdminAlertDto,
  type AdmissionPreviewDto,
  type AdmissionQrTokenDto,
  type ApplicationAdvanceSummaryDto,
  type ApplicationAllocationOptionsDto,
  type ApplicationCorrectionMetaDto,
  type ApplicationDocumentMetaDto,
  type ApplicationHistoryDto,
  type QrTokenStatus,
  type StudentApplicationDto,
  type StudentApplicationStatus,
  type StudentInvitationMetaDto,
} from '../../lib/admissions-api';
import { formatPaise, type BillingCycle } from '../../lib/hostel-billing-api';
import { resolvePortalPaths } from '../../lib/portals';

interface AdmissionsQrPanelProps {
  readonly hostelSlug?: string;
  readonly admissionsApi: ReturnType<
    typeof import('../../lib/admissions-api').createHostelAdmissionsApi
  >;
  readonly alerts: AdminAlertDto[];
  readonly onRefreshWorkspace: () => Promise<void>;
  readonly onError?: (msg: string) => void;
  readonly onSuccess?: (msg: string) => void;
}

const CORRECTION_FIELD_OPTIONS = [
  { key: 'fullName', label: 'Full Name' },
  { key: 'dateOfBirth', label: 'Date of Birth' },
  { key: 'gender', label: 'Gender' },
  { key: 'mobile', label: 'Mobile Number' },
  { key: 'email', label: 'Email Address' },
  { key: 'residentialAddress', label: 'Residential Address' },
  { key: 'identityDocType', label: 'Identity Document Type' },
  { key: 'identityDocNumber', label: 'Identity Document Number (Masked)' },
];

const CYCLES: BillingCycle[] = [
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'ANNUAL',
];

function billingCycleSuffix(cycle: BillingCycle): string {
  switch (cycle) {
    case 'MONTHLY':
      return '/month';
    case 'QUARTERLY':
      return '/quarter';
    case 'HALF_YEARLY':
      return '/half-year';
    case 'ANNUAL':
      return '/year';
  }
}

function billingCycleWord(cycle: BillingCycle): string {
  switch (cycle) {
    case 'MONTHLY':
      return 'Monthly';
    case 'QUARTERLY':
      return 'Quarterly';
    case 'HALF_YEARLY':
      return 'Half-Yearly';
    case 'ANNUAL':
      return 'Annual';
  }
}

const AUDIT_FIELD_LABELS: Record<string, string> = {
  calculatedPricePaise: 'Calculated Price',
  finalPricePaise: 'Final Agreed Price',
  priceAdjustmentReason: 'Price Adjustment Reason',
  bedCode: 'Selected Beds',
  buildingName: 'Building',
  roomNumber: 'Room',
  floorLabel: 'Floor',
  billingCycle: 'Billing Cycle',
  firstInvoiceAmountPaise: 'First Invoice Amount',
  status: 'Status',
  studentCode: 'Student Code',
  pricingBasis: 'Pricing Basis',
  feePlanName: 'Pricing Mode',
  startDate: 'Residency Start Date',
  invoiceNumber: 'Invoice Number',
  rejectionReason: 'Rejection Reason',
  deletionReason: 'Deletion Reason',
};

const AUDIT_FIELD_ORDER = [
  'status',
  'studentCode',
  'buildingName',
  'floorLabel',
  'roomNumber',
  'bedCode',
  'billingCycle',
  'pricingBasis',
  'calculatedPricePaise',
  'finalPricePaise',
  'priceAdjustmentReason',
  'firstInvoiceAmountPaise',
  'invoiceNumber',
  'startDate',
  'rejectionReason',
  'deletionReason',
];

function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return key === 'priceAdjustmentReason' ? 'None' : '—';
  }
  if (
    (key === 'calculatedPricePaise' ||
      key === 'finalPricePaise' ||
      key === 'firstInvoiceAmountPaise') &&
    typeof value === 'number'
  ) {
    return formatPaise(value, 'INR');
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(', ');
  }
  return String(value);
}

function getReadableAuditEntries(
  obj: Record<string, unknown> | null
): Array<{ key: string; label: string; value: string }> {
  if (!obj) return [];
  const entries: Array<{ key: string; label: string; value: string }> = [];
  const seen = new Set<string>();
  const skipKeys = new Set(['bedIds', 'feePlanName']);

  for (const key of AUDIT_FIELD_ORDER) {
    if (key in obj && !skipKeys.has(key)) {
      seen.add(key);
      entries.push({
        key,
        label: AUDIT_FIELD_LABELS[key] ?? key,
        value: formatAuditValue(key, obj[key]),
      });
    }
  }
  for (const [key, val] of Object.entries(obj)) {
    if (seen.has(key) || skipKeys.has(key)) continue;
    entries.push({
      key,
      label: AUDIT_FIELD_LABELS[key] ?? key,
      value: formatAuditValue(key, val),
    });
  }
  return entries;
}

function statusBadgeClass(status: StudentApplicationStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'bg-emerald-100 text-emerald-900 border border-emerald-200';
    case 'REJECTED':
      return 'bg-rose-100 text-rose-900 border border-rose-200';
    case 'CORRECTION_REQUESTED':
      return 'bg-amber-100 text-amber-950 border border-amber-200';
    case 'UNDER_REVIEW':
      return 'bg-blue-100 text-blue-900 border border-blue-200';
    default:
      return 'bg-slate-100 text-slate-900 border border-slate-200';
  }
}

function formatApplicationStatus(status: StudentApplicationStatus): string {
  switch (status) {
    case 'PENDING_REVIEW':
      return 'Pending Review';
    case 'UNDER_REVIEW':
      return 'Under Review';
    case 'CORRECTION_REQUESTED':
      return 'Correction Required';
    case 'APPROVED':
      return 'Approved';
    case 'REJECTED':
      return 'Rejected';
    default:
      return status;
  }
}

function formatSourceLabel(
  sourceType: string,
  campaignNameSnapshot: string | null
): string {
  if (campaignNameSnapshot && campaignNameSnapshot.trim().length > 0) {
    return campaignNameSnapshot;
  }
  return sourceType === 'PERMANENT_QR' ? 'Permanent QR' : 'Campaign QR';
}

async function downloadQrPng(url: string, label: string): Promise<void> {
  try {
    const highRes = await QRCode.toDataURL(url, {
      width: 720,
      margin: 3,
      errorCorrectionLevel: 'H',
    });
    const link = document.createElement('a');
    link.href = highRes;
    link.download = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    // Ignore fallback download error
  }
}

function QrPreviewTile({
  url,
  label,
  size = 'default',
  showDownload = true,
}: {
  readonly url: string;
  readonly label: string;
  readonly size?: 'default' | 'lg';
  readonly showDownload?: boolean;
}) {
  const [pngUrl, setPngUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size === 'lg' ? 320 : 240,
      margin: 2,
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => {
        if (active) setPngUrl(dataUrl);
      })
      .catch(() => {
        if (active) setPngUrl(null);
      });
    return () => {
      active = false;
    };
  }, [url, size]);

  const dimClass =
    size === 'lg' ? 'h-40 w-40 sm:h-44 sm:w-44' : 'h-32 w-32 sm:h-36 sm:w-36';

  return (
    <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm">
      {pngUrl ? (
        <img
          src={pngUrl}
          alt={`QR Code for ${label}`}
          className={`${dimClass} rounded-xl border border-slate-100`}
        />
      ) : (
        <div
          className={`flex ${dimClass} items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400`}
        >
          Rendering QR...
        </div>
      )}
      {showDownload && (
        <button
          type="button"
          onClick={() => void downloadQrPng(url, label)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
        >
          <Download className="h-3.5 w-3.5" /> Download PNG
        </button>
      )}
    </div>
  );
}

export const ADMISSIONS_POLL_INTERVAL_MS = 15_000;

export function shouldPollAdmissions(
  visibilityState: string | undefined,
  inFlight: boolean
): boolean {
  if (inFlight) return false;
  if (visibilityState && visibilityState !== 'visible') return false;
  return true;
}

export function AdmissionsQrPanel({
  hostelSlug,
  admissionsApi,
  alerts,
  onRefreshWorkspace,
  onError,
  onSuccess,
}: AdmissionsQrPanelProps) {
  const { hostelSlug: routeHostelSlug } = useParams<{ hostelSlug?: string }>();
  const studentLoginPath = resolvePortalPaths(
    'student',
    routeHostelSlug
  ).loginPath;
  const studentLoginUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${studentLoginPath}`
      : studentLoginPath;
  const [subTab, setSubTab] = useState<'applications' | 'qr'>('applications');
  const [notificationsExpanded, setNotificationsExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncInFlightRef = useRef(false);
  const [liveAlerts, setLiveAlerts] = useState<AdminAlertDto[]>(alerts);

  useEffect(() => {
    setLiveAlerts(alerts);
  }, [alerts]);

  // QR overview state
  const [permanentQr, setPermanentQr] = useState<AdmissionQrTokenDto | null>(
    null
  );
  const [permanentHistory, setPermanentHistory] = useState<
    AdmissionQrTokenDto[]
  >([]);
  const [campaigns, setCampaigns] = useState<AdmissionQrTokenDto[]>([]);

  // Campaign creation form
  const [campName, setCampName] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [campStartsAt, setCampStartsAt] = useState('');
  const [campExpiresAt, setCampExpiresAt] = useState(
    new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 16)
  );
  const [campNotes, setCampNotes] = useState('');

  // Applications list state
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [apps, setApps] = useState<StudentApplicationDto[]>([]);
  const [totalApps, setTotalApps] = useState(0);
  const [counts, setCounts] = useState({
    pendingReview: 0,
    underReview: 0,
    correctionRequested: 0,
    approved: 0,
    rejected: 0,
  });

  // Selected Application Detail (URL-persistent via ?applicationId=...)
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('applicationId');
  const setSelectedId = useCallback(
    (nextId: string | null) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextId) {
          next.set('applicationId', nextId);
        } else {
          next.delete('applicationId');
        }
        return next;
      });
    },
    [setSearchParams]
  );
  const effectiveHostelSlug = hostelSlug ?? routeHostelSlug ?? 'tenant';
  const getAllocDraftKey = useCallback(
    (appId: string) => `adm-alloc-draft:${effectiveHostelSlug}:${appId}`,
    [effectiveHostelSlug]
  );
  const clearAllocDraft = useCallback(
    (appId: string) => {
      if (typeof window === 'undefined') return;
      try {
        window.sessionStorage.removeItem(getAllocDraftKey(appId));
      } catch {
        // Ignore storage quota/access errors
      }
    },
    [getAllocDraftKey]
  );
  const [detail, setDetail] = useState<{
    application: StudentApplicationDto;
    linkedStudent: {
      studentId: string;
      studentCode: string;
      residencyStatus: string;
      accountStatus: string;
      mustResetPassword?: boolean;
      checkInDate: string | null;
      currentAllocation: {
        allocationId: string;
        buildingId: string | null;
        buildingName: string | null;
        roomId: string | null;
        roomNumber: string | null;
        roomType: string | null;
        bedId: string | null;
        bedCode: string | null;
        effectiveFrom: string;
      } | null;
    } | null;
    linkedInvoices: Array<{
      id: string;
      invoiceNumber: string | null;
      billingCycle: string | null;
      billingPeriodLabel: string;
      amountDuePaise: number;
      amountPaidPaise: number;
      dueDate: string;
      status: string;
      currency: string;
    }>;
    documents: ApplicationDocumentMetaDto[];
    history: ApplicationHistoryDto[];
    correctionRequests: ApplicationCorrectionMetaDto[];
    invitations: StudentInvitationMetaDto[];
    advanceSummary?: ApplicationAdvanceSummaryDto;
  } | null>(null);
  const [oneTimeCredentials, setOneTimeCredentials] = useState<{
    applicationId: string;
    username: string;
    temporaryPassword: string;
  } | null>(null);
  const [manualTempPassword, setManualTempPassword] = useState('');
  const [showManualTempPassword, setShowManualTempPassword] = useState(false);

  useEffect(() => {
    setManualTempPassword('');
    setShowManualTempPassword(false);
  }, [selectedId]);

  // Combined Review, Allocate & Approve State
  const [allocOptions, setAllocOptions] =
    useState<ApplicationAllocationOptionsDto | null>(null);
  const [allocBuildingId, setAllocBuildingId] = useState('');
  const [allocFloorLabel, setAllocFloorLabel] = useState('');
  const [allocRoomIds, setAllocRoomIds] = useState<string[]>([]);
  const [allocBedIds, setAllocBedIds] = useState<string[]>([]);
  const [allocRestoreWarning, setAllocRestoreWarning] = useState<string | null>(
    null
  );
  const [allocBillingCycle, setAllocBillingCycle] =
    useState<BillingCycle>('MONTHLY');
  const [allocFinalPriceRs, setAllocFinalPriceRs] = useState('');
  const [allocFinalPriceEdited, setAllocFinalPriceEdited] = useState(false);
  const [allocPriceAdjustReason, setAllocPriceAdjustReason] = useState('');
  const [allocStartDate, setAllocStartDate] = useState(() => localIsoToday(0));
  const previewRequestSeqRef = useRef(0);
  const [allocPreview, setAllocPreview] = useState<AdmissionPreviewDto | null>(
    null
  );
  const [allocOptionsLoading, setAllocOptionsLoading] = useState(false);
  const [allocOptionsError, setAllocOptionsError] = useState<string | null>(
    null
  );
  const allocOptionsSeqRef = useRef(0);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmExplicit, setConfirmExplicit] = useState(false);

  // Action modal / inline forms inside detail
  const [rejectReason, setRejectReason] = useState('');
  const [rejectConfirmPostApproval, setRejectConfirmPostApproval] =
    useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [showCorrBox, setShowCorrBox] = useState(false);
  const [corrReason, setCorrReason] = useState('');
  const [corrFields, setCorrFields] = useState<string[]>([
    'residentialAddress',
  ]);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    docKind: string;
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    url: string;
  } | null>(null);
  const [previewMinimized, setPreviewMinimized] = useState(false);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [allocRequestedAdvanceRs, setAllocRequestedAdvanceRs] = useState('0');
  const [campaignRotateTarget, setCampaignRotateTarget] =
    useState<AdmissionQrTokenDto | null>(null);
  const [campaignDeleteTarget, setCampaignDeleteTarget] =
    useState<AdmissionQrTokenDto | null>(null);
  const [isDeletingCampaign, setIsDeletingCampaign] = useState(false);
  const [deleteCampaignError, setDeleteCampaignError] = useState<string | null>(
    null
  );
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [isDeletingApp, setIsDeletingApp] = useState(false);
  const [deleteAppError, setDeleteAppError] = useState<string | null>(null);

  const unreadAlerts = useMemo(
    () => liveAlerts.filter((a) => !a.isRead),
    [liveAlerts]
  );

  const loadQrOverview = useCallback(
    async (opts?: { silent?: boolean }) => {
      try {
        const data = await admissionsApi.getQrOverview();
        setPermanentQr(data.permanentQr);
        setPermanentHistory(data.permanentHistory);
        setCampaigns(data.campaigns);
      } catch (err) {
        if (!opts?.silent) {
          onError?.(
            err instanceof Error ? err.message : 'Unable to load QR codes.'
          );
        }
      }
    },
    [admissionsApi, onError]
  );

  const loadApplications = useCallback(
    async (opts?: { silent?: boolean }) => {
      try {
        const data = await admissionsApi.listApplications({
          status: statusFilter,
          sourceType: sourceFilter,
          search: searchInput.trim() || undefined,
          page,
          pageSize: 15,
        });
        setApps(data.items);
        setTotalApps(data.total);
        setCounts(data.counts);
      } catch (err) {
        if (!opts?.silent) {
          onError?.(
            err instanceof Error ? err.message : 'Unable to load applications.'
          );
        }
      }
    },
    [admissionsApi, statusFilter, sourceFilter, searchInput, page, onError]
  );

  const syncAdmissionsData = useCallback(
    async (opts?: { silent?: boolean; includeWorkspace?: boolean }) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      if (!opts?.silent) {
        setIsSyncing(true);
      }
      try {
        const tasks: Array<Promise<unknown>> = [
          loadApplications({ silent: opts?.silent }),
          admissionsApi
            .listAdminAlerts()
            .then((res) => {
              setLiveAlerts(res.alerts);
            })
            .catch(() => undefined),
        ];
        if (subTab === 'qr' || !opts?.silent) {
          tasks.push(loadQrOverview({ silent: opts?.silent }));
        }
        if (opts?.includeWorkspace) {
          tasks.push(onRefreshWorkspace());
        }
        await Promise.all(tasks);
        if (!opts?.silent) {
          onSuccess?.('Admissions data refreshed.');
        }
      } catch (err) {
        if (!opts?.silent) {
          onError?.(
            err instanceof Error
              ? err.message
              : 'Unable to refresh admissions data.'
          );
        }
      } finally {
        syncInFlightRef.current = false;
        if (!opts?.silent) {
          setIsSyncing(false);
        }
      }
    },
    [
      admissionsApi,
      loadApplications,
      loadQrOverview,
      onError,
      onRefreshWorkspace,
      onSuccess,
      subTab,
    ]
  );

  const handleConfirmDeleteApplication = async () => {
    if (!detail || isDeletingApp) return;
    const deletingId = detail.application.id;
    const deletingName = detail.application.fullName;
    const deletingRef = detail.application.applicationRef;

    setIsDeletingApp(true);
    setDeleteAppError(null);
    try {
      await admissionsApi.deleteApplication(deletingId, deleteReason);
      clearAllocDraft(deletingId);
      setDeleteConfirmOpen(false);
      setDeleteReason('');
      setShowCorrBox(false);
      setShowRejectBox(false);

      const refreshed = await admissionsApi.listApplications({
        status: statusFilter,
        sourceType: sourceFilter,
        search: searchInput.trim() || undefined,
        page,
        pageSize: 15,
      });
      setApps(refreshed.items);
      setTotalApps(refreshed.total);
      setCounts(refreshed.counts);

      setSelectedId(null);
      setDetail(null);
      await onRefreshWorkspace?.();
      onSuccess?.(
        `Removed application ${deletingRef} (${deletingName}) from Applications Queue.`
      );
    } catch (err) {
      const msg =
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to delete application.';
      setDeleteAppError(msg);
      onError?.(msg);
    } finally {
      setIsDeletingApp(false);
    }
  };

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await admissionsApi.getApplicationDetail(id);
        setDetail(res);
        const reqAdvPaise = res.advanceSummary?.requestedAdvancePaise ?? 0;
        setAllocRequestedAdvanceRs(
          (reqAdvPaise / 100).toFixed(2).replace(/\.00$/, '')
        );
        setOneTimeCredentials((prev) =>
          prev?.applicationId === id ? prev : null
        );
        setConfirmExplicit(false);
        setAllocPreview(null);
        setPreviewError(null);
        if (
          res.application.status === 'PENDING_REVIEW' ||
          res.application.status === 'UNDER_REVIEW'
        ) {
          const optsSeq = ++allocOptionsSeqRef.current;
          setAllocOptionsLoading(true);
          setAllocOptionsError(null);
          try {
            const opts = await admissionsApi.getApplicationAllocationOptions(id);
            if (optsSeq === allocOptionsSeqRef.current) {
              setAllocOptions(opts);
              let restored = false;
              if (typeof window !== 'undefined') {
                try {
                  const rawDraft = window.sessionStorage.getItem(
                    getAllocDraftKey(id)
                  );
                  if (rawDraft) {
                    const parsed = JSON.parse(rawDraft) as {
                      buildingId?: string;
                      floorLabel?: string;
                      roomIds?: string[];
                      bedIds?: string[];
                      billingCycle?: BillingCycle;
                      startDate?: string;
                      finalPriceRs?: string;
                      finalPriceEdited?: boolean;
                      priceAdjustReason?: string;
                      requestedAdvanceRs?: string;
                    };
                    const validBuildingId =
                      parsed.buildingId &&
                      opts.buildings.some((b) => b.id === parsed.buildingId)
                        ? parsed.buildingId
                        : '';
                    const bldObj = opts.buildings.find(
                      (b) => b.id === validBuildingId
                    );
                    const validFloor =
                      validBuildingId &&
                      parsed.floorLabel &&
                      bldObj?.allFloors.includes(parsed.floorLabel)
                        ? parsed.floorLabel
                        : '';
                    const validRoomIds = validBuildingId
                      ? (parsed.roomIds ?? []).filter((rid) =>
                          opts.rooms.some(
                            (r) =>
                              r.id === rid &&
                              r.isEligible &&
                              r.buildingId === validBuildingId &&
                              (!validFloor || r.floorLabel === validFloor)
                          )
                        )
                      : [];
                    const rawBedIds = Array.isArray(parsed.bedIds)
                      ? parsed.bedIds
                      : [];
                    const validBedIds = rawBedIds.filter((bid) =>
                      opts.beds.some(
                        (b) =>
                          b.id === bid &&
                          b.isEligible &&
                          validRoomIds.includes(b.roomId)
                      )
                    );
                    setAllocBuildingId(validBuildingId);
                    setAllocFloorLabel(validFloor);
                    setAllocRoomIds(validRoomIds);
                    setAllocBedIds(validBedIds);
                    if (
                      rawBedIds.length > 0 &&
                      validBedIds.length < rawBedIds.length
                    ) {
                      setAllocRestoreWarning(
                        'Some previously selected beds are no longer available. Please review your bed selection.'
                      );
                    } else {
                      setAllocRestoreWarning(null);
                    }
                    if (
                      parsed.billingCycle &&
                      [
                        'MONTHLY',
                        'QUARTERLY',
                        'HALF_YEARLY',
                        'YEARLY',
                      ].includes(parsed.billingCycle)
                    ) {
                      setAllocBillingCycle(parsed.billingCycle);
                    }
                    if (
                      parsed.startDate &&
                      /^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate)
                    ) {
                      setAllocStartDate(parsed.startDate);
                    }
                    setAllocFinalPriceRs(
                      typeof parsed.finalPriceRs === 'string'
                        ? parsed.finalPriceRs
                        : ''
                    );
                    setAllocFinalPriceEdited(Boolean(parsed.finalPriceEdited));
                    setAllocPriceAdjustReason(
                      typeof parsed.priceAdjustReason === 'string'
                        ? parsed.priceAdjustReason
                        : ''
                    );
                    if (typeof parsed.requestedAdvanceRs === 'string') {
                      setAllocRequestedAdvanceRs(parsed.requestedAdvanceRs);
                    }
                    restored = true;
                  }
                } catch {
                  // Ignore malformed storage draft
                }
              }
              if (!restored) {
                setAllocBuildingId('');
                setAllocFloorLabel('');
                setAllocRoomIds([]);
                setAllocBedIds([]);
                setAllocRestoreWarning(null);
                setAllocFinalPriceRs('');
                setAllocFinalPriceEdited(false);
                setAllocPriceAdjustReason('');
              }
            }
          } catch (optsErr) {
            if (optsSeq === allocOptionsSeqRef.current) {
              setAllocOptions(null);
              setAllocOptionsError(
                optsErr instanceof Error
                  ? optsErr.message
                  : 'Unable to load live accommodation availability.'
              );
            }
          } finally {
            if (optsSeq === allocOptionsSeqRef.current) {
              setAllocOptionsLoading(false);
            }
          }
        } else {
          allocOptionsSeqRef.current += 1;
          setAllocOptions(null);
          setAllocOptionsError(null);
          setAllocOptionsLoading(false);
        }
      } catch (err) {
        onError?.(
          err instanceof Error
            ? err.message
            : 'Unable to load application detail.'
        );
      }
    },
    [admissionsApi, getAllocDraftKey, onError]
  );

  const refreshAllocationOptions = useCallback(
    async (applicationId: string) => {
      const optsSeq = ++allocOptionsSeqRef.current;
      setAllocOptionsLoading(true);
      setAllocOptionsError(null);
      try {
        const opts = await admissionsApi.getApplicationAllocationOptions(
          applicationId
        );
        if (optsSeq !== allocOptionsSeqRef.current) {
          return;
        }
        setAllocOptions(opts);
        setAllocBuildingId((prevBld) => {
          if (!prevBld) return '';
          return opts.buildings.some((b) => b.id === prevBld) ? prevBld : '';
        });
        setAllocFloorLabel((prevFloor) => {
          if (!prevFloor) return '';
          const bld = opts.buildings.find((b) => b.id === allocBuildingId);
          return bld && bld.allFloors.includes(prevFloor) ? prevFloor : '';
        });
        setAllocRoomIds((prevRooms) => {
          if (prevRooms.length === 0) return prevRooms;
          const validRoomIds = new Set(
            opts.rooms.filter((r) => r.isEligible).map((r) => r.id)
          );
          return prevRooms.filter((id) => validRoomIds.has(id));
        });
        setAllocBedIds((prevBeds) => {
          if (prevBeds.length === 0) return prevBeds;
          const validIds = new Set(
            opts.beds.filter((b) => b.isEligible).map((b) => b.id)
          );
          return prevBeds.filter((id) => validIds.has(id));
        });
      } catch (err) {
        if (optsSeq !== allocOptionsSeqRef.current) {
          return;
        }
        setAllocOptionsError(
          err instanceof Error
            ? err.message
            : 'Unable to refresh live accommodation availability.'
        );
      } finally {
        if (optsSeq === allocOptionsSeqRef.current) {
          setAllocOptionsLoading(false);
        }
      }
    },
    [admissionsApi, allocBuildingId]
  );

  const allBuildings = useMemo(
    () => allocOptions?.buildings ?? [],
    [allocOptions]
  );

  const selectedBuildingObj = useMemo(
    () => allBuildings.find((b) => b.id === allocBuildingId) ?? null,
    [allBuildings, allocBuildingId]
  );

  const availableFloorsForBuilding = useMemo(() => {
    return selectedBuildingObj ? selectedBuildingObj.allFloors : [];
  }, [selectedBuildingObj]);

  const eligibleRoomsForFloor = useMemo(() => {
    return (allocOptions?.rooms ?? []).filter(
      (r) =>
        r.isEligible &&
        r.buildingId === allocBuildingId &&
        (!allocFloorLabel || r.floorLabel === allocFloorLabel)
    );
  }, [allocOptions, allocBuildingId, allocFloorLabel]);

  const eligibleBedsForRoom = useMemo(() => {
    return (allocOptions?.beds ?? []).filter(
      (b) => b.isEligible && allocRoomIds.includes(b.roomId)
    );
  }, [allocOptions, allocRoomIds]);

  const primaryAllocRoomId = useMemo(() => {
    if (allocBedIds.length > 0) {
      const firstBed = (allocOptions?.beds ?? []).find(
        (b) => b.id === allocBedIds[0]
      );
      if (firstBed) return firstBed.roomId;
    }
    return allocRoomIds[0] ?? '';
  }, [allocBedIds, allocOptions, allocRoomIds]);

  useEffect(() => {
    if (
      !detail ||
      (detail.application.status !== 'PENDING_REVIEW' &&
        detail.application.status !== 'UNDER_REVIEW') ||
      allocOptionsLoading ||
      typeof window === 'undefined'
    ) {
      return;
    }
    try {
      window.sessionStorage.setItem(
        getAllocDraftKey(detail.application.id),
        JSON.stringify({
          buildingId: allocBuildingId,
          floorLabel: allocFloorLabel,
          roomIds: allocRoomIds,
          bedIds: allocBedIds,
          billingCycle: allocBillingCycle,
          startDate: allocStartDate,
          finalPriceRs: allocFinalPriceRs,
          finalPriceEdited: allocFinalPriceEdited,
          priceAdjustReason: allocPriceAdjustReason,
          requestedAdvanceRs: allocRequestedAdvanceRs,
        })
      );
    } catch {
      // Ignore storage quota/access errors
    }
  }, [
    detail,
    allocOptionsLoading,
    getAllocDraftKey,
    allocBuildingId,
    allocFloorLabel,
    allocRoomIds,
    allocBedIds,
    allocBillingCycle,
    allocStartDate,
    allocFinalPriceRs,
    allocFinalPriceEdited,
    allocPriceAdjustReason,
    allocRequestedAdvanceRs,
  ]);

  const triggerPreview = useCallback(async () => {
    const reqSeq = ++previewRequestSeqRef.current;
    if (
      !detail ||
      !allocBuildingId ||
      !primaryAllocRoomId ||
      allocBedIds.length === 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(allocStartDate)
    ) {
      setAllocPreview(null);
      setPreviewBusy(false);
      return;
    }
    let parsedFinalPricePaise: number | undefined;
    if (allocFinalPriceEdited && allocFinalPriceRs.trim() !== '') {
      const numericRs = Number(allocFinalPriceRs.trim());
      if (!Number.isFinite(numericRs) || numericRs < 0) {
        setAllocPreview(null);
        setPreviewBusy(false);
        setPreviewError(
          'Final Price must be a valid non-negative amount in rupees.'
        );
        return;
      }
      parsedFinalPricePaise = Math.round(numericRs * 100);
    }
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const res = await admissionsApi.previewAdmissionAllocation(
        detail.application.id,
        {
          buildingId: allocBuildingId,
          floorLabel: allocFloorLabel || null,
          roomId: primaryAllocRoomId,
          bedIds: allocBedIds,
          billingCycle: allocBillingCycle,
          startDate: allocStartDate,
          finalPricePaise: parsedFinalPricePaise,
        }
      );
      if (reqSeq !== previewRequestSeqRef.current) {
        return;
      }
      setAllocPreview(res.preview);
      if (!allocFinalPriceEdited) {
        const defaultRs = (res.preview.calculatedPricePaise / 100)
          .toFixed(2)
          .replace(/\.00$/, '');
        setAllocFinalPriceRs(defaultRs);
      }
    } catch (err) {
      if (reqSeq !== previewRequestSeqRef.current) {
        return;
      }
      setAllocPreview(null);
      setPreviewError(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to preview admission pricing.'
      );
    } finally {
      if (reqSeq === previewRequestSeqRef.current) {
        setPreviewBusy(false);
      }
    }
  }, [
    admissionsApi,
    detail,
    allocBuildingId,
    allocFloorLabel,
    primaryAllocRoomId,
    allocBedIds,
    allocBillingCycle,
    allocStartDate,
    allocFinalPriceEdited,
    allocFinalPriceRs,
  ]);

  useEffect(() => {
    if (
      detail &&
      (detail.application.status === 'PENDING_REVIEW' ||
        detail.application.status === 'UNDER_REVIEW') &&
      allocBuildingId &&
      primaryAllocRoomId &&
      allocBedIds.length > 0 &&
      allocStartDate
    ) {
      void triggerPreview();
    } else {
      setAllocPreview(null);
    }
  }, [
    detail,
    allocBuildingId,
    primaryAllocRoomId,
    allocBedIds,
    allocBillingCycle,
    allocStartDate,
    triggerPreview,
  ]);

  useEffect(() => {
    void loadQrOverview();
  }, [loadQrOverview]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  // Automatic 15s polling (paused when hidden) + immediate sync on tab focus/visibility return
  useEffect(() => {
    const intervalId = setInterval(() => {
      const vis =
        typeof document !== 'undefined' ? document.visibilityState : 'visible';
      if (shouldPollAdmissions(vis, syncInFlightRef.current)) {
        void syncAdmissionsData({ silent: true });
      }
    }, ADMISSIONS_POLL_INTERVAL_MS);

    const handleVisibilityOrFocus = () => {
      const vis =
        typeof document !== 'undefined' ? document.visibilityState : 'visible';
      if (shouldPollAdmissions(vis, syncInFlightRef.current)) {
        void syncAdmissionsData({ silent: true });
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    return () => {
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityOrFocus
        );
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
    };
  }, [syncAdmissionsData]);

  const runAction = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await Promise.all([
        loadQrOverview(),
        loadApplications(),
        onRefreshWorkspace(),
      ]);
      if (selectedId) {
        await loadDetail(selectedId);
      }
      onSuccess?.(okMsg);
    } catch (err) {
      onError?.(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Admission action failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onSuccess?.('Registration link copied to clipboard.');
    } catch {
      onError?.('Clipboard copy failed; copy the URL manually.');
    }
  };

  const handleCreateCampaign = async (e: FormEvent) => {
    e.preventDefault();
    const expiresIso = campExpiresAt
      ? new Date(campExpiresAt).toISOString()
      : new Date(Date.now() + 7 * 86_400_000).toISOString();
    const startsIso = campStartsAt
      ? new Date(campStartsAt).toISOString()
      : undefined;
    await runAction(async () => {
      await admissionsApi.createCampaignQr({
        campaignName: campName,
        description: campDesc || undefined,
        startsAt: startsIso,
        expiresAt: expiresIso,
        internalNotes: campNotes || undefined,
      });
      setCampName('');
      setCampDesc('');
      setCampNotes('');
    }, `Created campaign QR "${campName}".`);
  };

  const handleUpdateQrStatus = async (qrId: string, status: QrTokenStatus) => {
    await runAction(
      () => admissionsApi.updateQrStatus(qrId, status).then(() => undefined),
      `QR link status set to ${status}.`
    );
  };

  const handleRotatePermanent = async () => {
    setConfirmRotateOpen(false);
    await runAction(
      () => admissionsApi.rotatePermanentQr().then(() => undefined),
      'Rotated Permanent QR. Previous link is now revoked.'
    );
  };

  const handleConfirmRotateCampaign = async () => {
    if (!campaignRotateTarget) return;
    const target = campaignRotateTarget;
    setCampaignRotateTarget(null);
    await runAction(
      () => admissionsApi.rotateCampaignQr(target.id).then(() => undefined),
      `Rotated QR link for "${target.campaignName}". Previous link is no longer valid.`
    );
  };

  const handleConfirmDeleteCampaign = async () => {
    if (!campaignDeleteTarget) return;
    const target = campaignDeleteTarget;
    setIsDeletingCampaign(true);
    setDeleteCampaignError(null);
    try {
      await admissionsApi.deleteCampaignQr(target.id);
      await Promise.all([
        loadQrOverview(),
        loadApplications(),
        onRefreshWorkspace(),
      ]);
      setCampaignDeleteTarget(null);
      onSuccess?.(`Deleted campaign QR "${target.campaignName}".`);
    } catch (err) {
      const msg =
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Failed to delete campaign QR.';
      setDeleteCampaignError(msg);
      onError?.(msg);
    } finally {
      setIsDeletingCampaign(false);
    }
  };

  const toggleCorrField = (key: string) => {
    setCorrFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Top Navigation Cards + Compact Refresh */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Admissions workspace sections"
          className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-1 sm:items-stretch sm:gap-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'applications'}
            onClick={() => setSubTab('applications')}
            className={`group flex min-h-[54px] sm:min-h-[64px] items-center gap-2.5 sm:gap-3 rounded-2xl border p-2.5 sm:px-5 sm:py-3.5 text-left transition-colors cursor-pointer min-w-0 sm:min-w-[250px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              subTab === 'applications'
                ? 'border-blue-600 bg-blue-50/90 ring-2 ring-blue-600/20 shadow-xs'
                : 'border-slate-300 bg-white hover:bg-slate-50 shadow-xs'
            }`}
          >
            <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs">
              <ClipboardList className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-base font-bold text-slate-900 truncate">
                Applications Queue
              </p>
              <p className="mt-0.5 text-[11px] sm:text-sm font-semibold text-blue-800 truncate">
                {counts.pendingReview + counts.underReview} active · {totalApps}{' '}
                total
              </p>
            </div>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'qr'}
            onClick={() => setSubTab('qr')}
            className={`group flex min-h-[54px] sm:min-h-[64px] items-center gap-2.5 sm:gap-3 rounded-2xl border p-2.5 sm:px-5 sm:py-3.5 text-left transition-colors cursor-pointer min-w-0 sm:min-w-[250px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-600 ${
              subTab === 'qr'
                ? 'border-purple-600 bg-purple-50/90 ring-2 ring-purple-600/20 shadow-xs'
                : 'border-slate-300 bg-white hover:bg-slate-50 shadow-xs'
            }`}
          >
            <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white shadow-xs">
              <QrCode className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-base font-bold text-slate-900 truncate">
                QR Management
              </p>
              <p className="mt-0.5 text-[11px] sm:text-sm font-medium text-slate-700 truncate">
                {campaigns.length} campaign{campaigns.length === 1 ? '' : 's'}
              </p>
            </div>
          </button>
        </div>

        <button
          type="button"
          disabled={busy || isSyncing}
          onClick={() => {
            void syncAdmissionsData({ silent: false, includeWorkspace: true });
            if (selectedId) {
              void loadDetail(selectedId);
            }
          }}
          className="inline-flex min-h-[40px] sm:min-h-[44px] shrink-0 items-center justify-center gap-2 self-end sm:self-center rounded-xl border border-slate-300 bg-white px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <RefreshCw
            className={`h-4 w-4 text-blue-700 ${busy || isSyncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isSyncing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Compact Clickable Single-Line Unread Admission Notifications — Applications Queue only */}
      {subTab === 'applications' && (
        <section
          aria-label="Unread Admission Notifications"
          className="rounded-xl border border-blue-200 bg-blue-50/75 shadow-xs"
        >
          <button
            type="button"
            aria-expanded={notificationsExpanded}
            aria-label="Toggle unread admission notifications"
            onClick={() => setNotificationsExpanded((v) => !v)}
            className="flex w-full flex-nowrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 sm:px-4 sm:py-3 text-left transition-colors hover:bg-blue-100/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Bell className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
              <span className="truncate text-sm font-semibold text-blue-950">
                Unread Admission Notifications
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                aria-label={`${unreadAlerts.length} unread notifications`}
                className={`inline-flex min-w-[24px] items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ${
                  unreadAlerts.length > 0
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {unreadAlerts.length}
              </span>
              {notificationsExpanded ? (
                <ChevronUp
                  className="h-4 w-4 shrink-0 text-blue-900"
                  aria-hidden="true"
                />
              ) : (
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-blue-900"
                  aria-hidden="true"
                />
              )}
            </div>
          </button>

          {notificationsExpanded && (
            <div className="space-y-2 border-t border-blue-200/80 px-3 py-2.5 sm:px-4">
              {unreadAlerts.length === 0 ? (
                <p className="rounded-lg border border-blue-100 bg-white px-3 py-2 text-sm text-slate-600">
                  No unread notifications
                </p>
              ) : (
                unreadAlerts.map((al) => {
                  const matchedApp = al.entityId
                    ? apps.find((a) => a.id === al.entityId)
                    : undefined;
                  return (
                    <div
                      key={al.id}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-blue-100 bg-white px-3 py-2.5 text-sm shadow-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {matchedApp ? matchedApp.fullName : al.title}
                          </span>
                          {matchedApp && (
                            <span className="font-mono text-xs font-medium text-slate-600">
                              · {matchedApp.applicationRef}
                            </span>
                          )}
                          {matchedApp && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                              {formatSourceLabel(
                                matchedApp.sourceType,
                                matchedApp.campaignNameSnapshot
                              )}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs sm:text-sm text-slate-700">
                          {al.message}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {al.entityType === 'student_applications' &&
                          al.entityId && (
                            <button
                              type="button"
                              onClick={() => {
                                setSubTab('applications');
                                setSelectedId(al.entityId);
                              }}
                              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Inspect
                            </button>
                          )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              () =>
                                admissionsApi
                                  .markAdminAlertRead(al.id)
                                  .then(() => undefined),
                              'Marked alert as read.'
                            )
                          }
                          className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-600"
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-slate-700"
                            aria-hidden="true"
                          />
                          Mark as Read
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>
      )}

      {subTab === 'qr' ? (
        <div className="space-y-6">
          {/* Permanent Hostel Registration QR */}
          <section
            aria-label="Permanent Hostel Registration QR"
            className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white via-indigo-50/30 to-sky-50/40 p-4 sm:p-6 shadow-sm"
          >
            <div className="flex flex-col gap-3 border-b border-indigo-100/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm">
                  <QrCode className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      Hostel Registration QR
                    </h3>
                    {permanentQr && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                        ACTIVE
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {permanentQr && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmRotateOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Rotate Permanent QR
                  </button>
                </div>
              )}
            </div>

            {permanentQr ? (
              <div className="mt-5 flex flex-col gap-5 lg:flex-row lg:items-start">
                <div className="flex justify-center lg:shrink-0">
                  <QrPreviewTile
                    url={buildPublicActionUrl(
                      `/register/${permanentQr.publicToken}`,
                      hostelSlug
                    )}
                    label={`${hostelSlug ?? 'hostel'}-permanent`}
                    size="lg"
                    showDownload={false}
                  />
                </div>

                <div className="flex-1 space-y-4 min-w-0">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-blue-100 bg-blue-50/80 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">
                        Submissions
                      </p>
                      <p className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">
                        {permanentQr.submissionCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-violet-100 bg-violet-50/80 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
                        Prior Rotations
                      </p>
                      <p className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">
                        {Math.max(0, permanentHistory.length - 1)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white/90 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Registration URL
                    </p>
                    <p className="mt-1 break-all font-mono text-xs text-slate-800">
                      {buildPublicActionUrl(
                        `/register/${permanentQr.publicToken}`,
                        hostelSlug
                      )}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            buildPublicActionUrl(
                              `/register/${permanentQr.publicToken}`,
                              hostelSlug
                            )
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5 text-indigo-600" /> Copy
                      </button>
                      <a
                        href={buildPublicActionUrl(
                          `/register/${permanentQr.publicToken}`,
                          hostelSlug
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open Form
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          void downloadQrPng(
                            buildPublicActionUrl(
                              `/register/${permanentQr.publicToken}`,
                              hostelSlug
                            ),
                            `${hostelSlug ?? 'hostel'}-permanent`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-600" /> Download PNG
                      </button>
                    </div>
                  </div>

                  {confirmRotateOpen && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
                      <p className="font-semibold">
                        Confirm Permanent QR Rotation?
                      </p>
                      <p className="mt-1 text-rose-800">
                        Rotating immediately revokes the current Permanent QR token. Any printed posters with the old QR code will stop working. Existing applications remain safe.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRotatePermanent()}
                          className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          Confirm Rotate
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRotateOpen(false)}
                          className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-medium text-rose-800 hover:bg-rose-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500">
                Loading Permanent Hostel Registration QR...
              </div>
            )}
          </section>

          {/* Create Campaign QR */}
          <form
            onSubmit={handleCreateCampaign}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
                <QrCode className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Create Campaign QR
                </h3>
                <p className="text-xs text-slate-500">
                  Launch time-limited intake campaigns (campus fairs, summer batch, walk-in drive).
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-medium text-slate-700">
                Campaign Name *
                <input
                  required
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign Name (Fall 2026 Walk-In)"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Start Time (optional)
                <input
                  type="datetime-local"
                  value={campStartsAt}
                  onChange={(e) => setCampStartsAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Expiry Date &amp; Time *
                <input
                  type="datetime-local"
                  required
                  value={campExpiresAt}
                  onChange={(e) => setCampExpiresAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                Applicant-visible Description (optional)
                <input
                  value={campDesc}
                  onChange={(e) => setCampDesc(e.target.value)}
                  placeholder="Applicant-visible description"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Internal Staff Notes (optional)
                <input
                  value={campNotes}
                  onChange={(e) => setCampNotes(e.target.value)}
                  placeholder="Internal staff notes (private)"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </label>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
              >
                <QrCode className="h-3.5 w-3.5" /> Generate Campaign QR
              </button>
            </div>
          </form>

          {/* Campaign QR Directory */}
          <section
            aria-label="Campaign QR Directory"
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Campaign QR Directory
                </h3>
                <p className="text-xs text-slate-500">
                  Manage active, paused, and expired intake campaign QR codes.
                </p>
              </div>
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                {campaigns.length} Campaign{campaigns.length === 1 ? '' : 's'}
              </span>
            </div>

            {campaigns.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center text-xs text-slate-500">
                No campaign QRs created yet. Use the form above to create an intake campaign.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {campaigns.map((camp) => {
                  const campUrl = buildPublicActionUrl(
                    `/register/${camp.publicToken}`,
                    hostelSlug
                  );
                  return (
                    <article
                      key={camp.id}
                      className="rounded-2xl border border-slate-200/90 bg-slate-50/40 p-4 sm:p-5 transition hover:border-slate-300"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                        <div className="flex justify-center lg:shrink-0">
                          <QrPreviewTile
                            url={campUrl}
                            label={camp.campaignName}
                            showDownload={false}
                          />
                        </div>

                        <div className="flex-1 space-y-3 min-w-0">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-bold text-slate-900 sm:text-base">
                                  {camp.campaignName}
                                </h4>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                    camp.status === 'ACTIVE'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : camp.status === 'PAUSED'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {camp.status}
                                </span>
                              </div>
                              {camp.description && (
                                <p className="mt-1 text-xs text-slate-600">
                                  {camp.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                                Submissions
                              </p>
                              <p className="mt-0.5 text-sm font-bold text-slate-900">
                                {camp.submissionCount}
                              </p>
                            </div>
                            <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                                Last Submission
                              </p>
                              <p className="mt-0.5 text-xs font-semibold text-slate-900">
                                {camp.lastSubmittedAt
                                  ? new Date(
                                      camp.lastSubmittedAt
                                    ).toLocaleString()
                                  : 'No submissions yet'}
                              </p>
                            </div>
                            <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                Created
                              </p>
                              <p className="mt-0.5 text-xs font-semibold text-slate-800">
                                {new Date(camp.createdAt).toLocaleDateString()}
                              </p>
                            </div>
                            <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                                Expires
                              </p>
                              <p className="mt-0.5 text-xs font-semibold text-slate-900">
                                {camp.expiresAt
                                  ? new Date(camp.expiresAt).toLocaleString()
                                  : 'Never'}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-white p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Registration URL
                            </p>
                            <p className="mt-1 break-all font-mono text-[11px] text-slate-700">
                              {campUrl}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleCopy(campUrl)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Copy className="h-3.5 w-3.5 text-indigo-600" /> Copy URL
                              </button>
                              <a
                                href={campUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-slate-600" /> Open Form
                              </a>
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadQrPng(campUrl, camp.campaignName)
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3.5 w-3.5 text-slate-600" /> Download PNG
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {camp.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateQrStatus(camp.id, 'PAUSED')
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <PauseCircle className="h-3.5 w-3.5" /> Pause
                                </button>
                              )}
                              {camp.status === 'PAUSED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateQrStatus(camp.id, 'ACTIVE')
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <PlayCircle className="h-3.5 w-3.5" /> Resume
                                </button>
                              )}
                              {camp.status !== 'REVOKED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setCampaignRotateTarget(camp)}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" /> Rotate
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy || isDeletingCampaign}
                                onClick={() => {
                                  setDeleteCampaignError(null);
                                  setCampaignDeleteTarget(camp);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Applications Queue (Full-Width List/Table OR Dedicated Full-Width Details) */
        <div className="space-y-4">
          {!selectedId ? (
            <>
              {/* Filters & Search */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex flex-col gap-3 sm:gap-4">
              <div
                role="group"
                aria-label="Filter applications by status"
                className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible lg:pb-0"
              >
                {[
                  { id: 'ALL', label: 'All Applications' },
                  {
                    id: 'PENDING_REVIEW',
                    label: `Pending (${counts.pendingReview})`,
                  },
                  {
                    id: 'UNDER_REVIEW',
                    label: `Under Review (${counts.underReview})`,
                  },
                  {
                    id: 'CORRECTION_REQUESTED',
                    label: `Correction Required (${counts.correctionRequested})`,
                  },
                  {
                    id: 'APPROVED',
                    label: `Approved (${counts.approved})`,
                  },
                  { id: 'REJECTED', label: `Rejected (${counts.rejected})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={statusFilter === tab.id}
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setPage(1);
                    }}
                    className={`min-h-[40px] sm:min-h-[44px] shrink-0 rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-sm sm:text-base font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 ${
                      statusFilter === tab.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-md">
                  <Search
                    className="pointer-events-none absolute left-3 top-3 sm:top-3.5 h-4 w-4 sm:h-5 sm:w-5 text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search applications"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search student name, reference, mobile, or email..."
                    className="min-h-[42px] sm:min-h-[48px] w-full rounded-xl border border-slate-300 bg-white pl-9 sm:pl-11 pr-3 sm:pr-4 text-sm sm:text-base text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="admissions-source-filter"
                    className="text-sm font-medium text-slate-600 shrink-0"
                  >
                    Source:
                  </label>
                  <select
                    id="admissions-source-filter"
                    value={sourceFilter}
                    onChange={(e) => {
                      setSourceFilter(e.target.value);
                      setPage(1);
                    }}
                    className="min-h-[40px] sm:min-h-[44px] w-full sm:w-auto rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    <option value="ALL">All Sources</option>
                    <option value="PERMANENT_QR">Permanent QR</option>
                    <option value="CAMPAIGN_QR">Campaign QR</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width Applications Table (Desktop) + Compact Cards (Mobile) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Applications ({totalApps})
              </h3>
              <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[40px] sm:min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 sm:px-3.5 py-1.5 sm:py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Previous
                </button>
                <span className="px-1 font-semibold text-slate-700">
                  Page {page}
                </span>
                <button
                  type="button"
                  disabled={page * 15 >= totalApps}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[40px] sm:min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 sm:px-3.5 py-1.5 sm:py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Next
                </button>
              </div>
            </div>

            {apps.length === 0 ? (
              <p className="py-8 text-center text-sm sm:text-base font-medium text-slate-600">
                No applications match the current filter.
              </p>
            ) : (
              <>
                {/* Desktop Full-Width Table */}
                <div className="mt-4 hidden lg:block overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-700">
                        <th className="px-3.5 py-3">Student Name</th>
                        <th className="px-3.5 py-3">Application Reference</th>
                        <th className="px-3.5 py-3">Mobile Number</th>
                        <th className="px-3.5 py-3">Application Status</th>
                        <th className="px-3.5 py-3">Submission Date</th>
                        <th className="px-3.5 py-3">Registration Source</th>
                        <th className="px-3.5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {apps.map((app) => {
                        const hasDup = Boolean(
                          app.duplicateWarningJson?.matchingPhone ||
                            app.duplicateWarningJson?.matchingEmail
                        );
                        return (
                          <tr
                            key={app.id}
                            tabIndex={0}
                            onClick={() => setSelectedId(app.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedId(app.id);
                              }
                            }}
                            className="cursor-pointer transition-colors hover:bg-blue-50/50 focus-visible:bg-blue-50/70 focus-visible:outline-none"
                          >
                            <td className="px-3.5 py-3.5 align-middle">
                              <div className="font-bold text-slate-900 text-base">
                                {app.fullName}
                              </div>
                              <div className="text-xs text-slate-600">
                                {app.email}
                              </div>
                              {hasDup && (
                                <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 border border-amber-200">
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  Potential Duplicate
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-3.5 align-middle font-mono text-sm font-semibold text-slate-800">
                              {app.applicationRef}
                            </td>
                            <td className="px-3.5 py-3.5 align-middle text-sm font-medium text-slate-800 whitespace-nowrap">
                              {app.mobile}
                            </td>
                            <td className="px-3.5 py-3.5 align-middle whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${statusBadgeClass(
                                  app.status
                                )}`}
                              >
                                {app.status === 'APPROVED' && (
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {app.status === 'REJECTED' && (
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {app.status === 'CORRECTION_REQUESTED' && (
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {(app.status === 'PENDING_REVIEW' ||
                                  app.status === 'UNDER_REVIEW') && (
                                  <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                {formatApplicationStatus(app.status)}
                              </span>
                            </td>
                            <td className="px-3.5 py-3.5 align-middle text-sm text-slate-800 whitespace-nowrap">
                              {new Date(app.submittedAt).toLocaleDateString()}
                            </td>
                            <td className="px-3.5 py-3.5 align-middle">
                              <span className="inline-block rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
                                {formatSourceLabel(
                                  app.sourceType,
                                  app.campaignNameSnapshot
                                )}
                              </span>
                            </td>
                            <td className="px-3.5 py-3.5 align-middle text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedId(app.id);
                                }}
                                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                View Details
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Application Cards */}
                <div className="mt-3 space-y-2.5 lg:hidden">
                  {apps.map((app) => {
                    const hasDup = Boolean(
                      app.duplicateWarningJson?.matchingPhone ||
                        app.duplicateWarningJson?.matchingEmail
                    );
                    return (
                      <div
                        key={app.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedId(app.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(app.id);
                          }
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-left transition-colors hover:bg-slate-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-base font-bold text-slate-900 break-words">
                              {app.fullName}
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-medium text-slate-700">
                              {app.applicationRef}
                            </p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                              app.status
                            )}`}
                          >
                            {app.status === 'APPROVED' && (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {app.status === 'REJECTED' && (
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {app.status === 'CORRECTION_REQUESTED' && (
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {(app.status === 'PENDING_REVIEW' ||
                              app.status === 'UNDER_REVIEW') && (
                              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {formatApplicationStatus(app.status)}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-800">
                          <span className="font-medium">{app.mobile}</span>
                          <span className="text-xs text-slate-700">
                            Submitted:{' '}
                            <strong className="font-semibold text-slate-900">
                              {new Date(app.submittedAt).toLocaleDateString()}
                            </strong>
                          </span>
                        </div>

                        {hasDup && (
                          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-950">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Potential Duplicate Mobile or Email
                          </div>
                        )}

                        <div className="mt-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(app.id);
                            }}
                            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            View Application
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        /* Dedicated Full-Width Application Details View (Desktop + Mobile) */
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-6 shadow-xs">
          <div className="mb-4 border-b border-slate-200 pb-3.5">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
                setPreviewDoc(null);
                setPreviewMinimized(false);
                setPreviewLoadError(false);
              }}
              className="inline-flex min-h-[40px] sm:min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-1.5 text-sm font-semibold text-slate-900 hover:bg-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Applications
            </button>
          </div>
          {!detail ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-sm sm:text-base text-slate-600">
              <FileText className="mb-3 h-9 w-9 text-slate-400" aria-hidden="true" />
              <p className="font-medium">Loading application details...</p>
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-6">
                  {/* Top Student Summary Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-slate-200 pb-3.5 sm:pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg sm:text-2xl font-bold text-slate-900">
                          {detail.application.fullName}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-0.5 sm:py-1 text-xs sm:text-sm font-semibold ${statusBadgeClass(
                            detail.application.status
                          )}`}
                        >
                          {formatApplicationStatus(detail.application.status)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm sm:text-base text-slate-700">
                        Reference:{' '}
                        <strong className="font-mono font-bold text-slate-900">
                          {detail.application.applicationRef}
                        </strong>{' '}
                        · Submitted{' '}
                        {new Date(
                          detail.application.submittedAt
                        ).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Duplicate warning alert */}
                  {(detail.application.duplicateWarningJson?.matchingEmail ||
                    detail.application.duplicateWarningJson?.matchingPhone) && (
                    <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">
                      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
                      <div>
                        <p className="font-bold">
                          Duplicate Candidate Flagged
                        </p>
                        <p className="mt-0.5 text-sm sm:text-base">
                          Matching{' '}
                          {[
                            detail.application.duplicateWarningJson.matchingPhone
                              ? 'mobile number'
                              : null,
                            detail.application.duplicateWarningJson.matchingEmail
                              ? 'email address'
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' and ')}{' '}
                          found on{' '}
                          {
                            detail.application.duplicateWarningJson
                              .matchedApplicationIds.length
                          }{' '}
                          existing application(s) and{' '}
                          {
                            detail.application.duplicateWarningJson
                              .matchedStudentIds.length
                          }{' '}
                          student profile(s).
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Section A: Compact Student Information */}
                  <section
                    aria-label="Student Information"
                    className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 sm:px-4"
                  >
                    <h4 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                      Student Information
                    </h4>
                    <dl className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200/70 py-1.5">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Full Name
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right">
                          {detail.application.fullName}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200/70 py-1.5">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Date of Birth
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right">
                          {detail.application.dateOfBirth}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200/70 py-1.5">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Gender
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right">
                          {detail.application.gender}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200/70 py-1.5">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Mobile Number
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right">
                          {detail.application.mobile}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-b border-slate-200/70 py-1.5 sm:border-b-0">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Email Address
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right break-all">
                          {detail.application.email}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 py-1.5">
                        <dt className="text-xs font-medium text-slate-600 shrink-0">
                          Residential Address
                        </dt>
                        <dd className="text-sm font-semibold text-slate-900 text-right">
                          {detail.application.residentialAddress}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  {/* Section B & C: Compact Identity & Registration Information */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <section
                      aria-label="Identity Information"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 sm:px-4"
                    >
                      <h4 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                        Identity Information
                      </h4>
                      <dl className="mt-1.5 divide-y divide-slate-200/70">
                        <div className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-xs font-medium text-slate-600 shrink-0">
                            Document Type
                          </dt>
                          <dd className="text-sm font-semibold text-slate-900 text-right">
                            {detail.application.identityDocType}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-xs font-medium text-slate-600 shrink-0">
                            Masked Number
                          </dt>
                          <dd className="font-mono text-sm font-semibold text-slate-900 text-right">
                            {detail.application.identityDocNumberMasked}
                          </dd>
                        </div>
                      </dl>
                    </section>

                    <section
                      aria-label="Registration Information"
                      className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 sm:px-4"
                    >
                      <h4 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                        Registration Information
                      </h4>
                      <dl className="mt-1.5 divide-y divide-slate-200/70">
                        <div className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-xs font-medium text-slate-600 shrink-0">
                            Application Ref
                          </dt>
                          <dd className="font-mono text-sm font-semibold text-slate-900 text-right">
                            {detail.application.applicationRef}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-xs font-medium text-slate-600 shrink-0">
                            Source
                          </dt>
                          <dd className="text-sm font-semibold text-slate-900 text-right">
                            {formatSourceLabel(
                              detail.application.sourceType,
                              detail.application.campaignNameSnapshot
                            )}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 py-1.5">
                          <dt className="text-xs font-medium text-slate-600 shrink-0">
                            Version
                          </dt>
                          <dd className="text-sm font-semibold text-slate-900 text-right">
                            Version {detail.application.versionNumber}
                          </dd>
                        </div>
                      </dl>
                    </section>
                  </div>

                  {/* Section D: Compact Uploaded Documents */}
                  <section aria-label="Uploaded Documents">
                    <h4 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                      Uploaded Documents ({detail.documents.length})
                    </h4>
                    <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {detail.documents.map((doc) => {
                        const docUrl = admissionsApi.getDocumentUrl(
                          detail.application.id,
                          doc.id
                        );
                        const isImage = doc.mimeType.startsWith('image/');
                        return (
                          <div
                            key={doc.id}
                            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs"
                          >
                            {isImage ? (
                              <img
                                src={docUrl}
                                alt={doc.docKind}
                                className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-slate-100 object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                                <FileText className="h-5 w-5" aria-hidden="true" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {doc.docKind.replace('_', ' ')}
                              </p>
                              <p className="text-xs text-slate-600 truncate">
                                {doc.fileName} · {(doc.fileSizeBytes / 1024).toFixed(0)} KB
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {isImage ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewLoadError(false);
                                    setPreviewMinimized(false);
                                    setPreviewDoc({
                                      id: doc.id,
                                      docKind: doc.docKind,
                                      fileName: doc.fileName,
                                      fileSizeBytes: doc.fileSizeBytes,
                                      mimeType: doc.mimeType,
                                      url: docUrl,
                                    });
                                  }}
                                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  View
                                </button>
                              ) : (
                                <a
                                  href={docUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  View
                                </a>
                              )}
                              <a
                                href={docUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open or download ${doc.docKind.replace('_', ' ')}`}
                                title="Open / Download"
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-600"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {(detail.application.status === 'CORRECTION_REQUESTED' ||
                    detail.application.status === 'REJECTED') && (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-base text-slate-800">
                        {detail.application.status === 'REJECTED'
                          ? 'This application was rejected. You can safely remove it from the Applications Queue.'
                          : 'Correction has been requested from the applicant. You can also remove this application from the queue if unneeded.'}
                      </p>
                      <button
                        type="button"
                        disabled={busy || isDeletingApp}
                        onClick={() => {
                          setDeleteAppError(null);
                          setDeleteReason('');
                          setDeleteConfirmOpen(true);
                        }}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-rose-500 bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete Application
                      </button>
                    </div>
                  )}

                  {/* Combined Review, Allocate & Approve Admission Desk + Post-Approval Management */}
                  {(detail.application.status === 'PENDING_REVIEW' ||
                    detail.application.status === 'UNDER_REVIEW' ||
                    detail.application.status === 'APPROVED') && (
                    <div className="space-y-4 rounded-2xl border border-blue-200/90 bg-white p-4 sm:p-5 shadow-sm">
                      <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5">
                        <h4 className="flex items-center gap-2 text-base font-bold text-slate-900">
                          <BedDouble className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                          {detail.application.status === 'APPROVED'
                            ? 'Application Status & Post-Approval Actions'
                            : 'Application Actions & Bed Allocation'}
                        </h4>
                        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                          {(detail.application.status === 'PENDING_REVIEW' ||
                            detail.application.status === 'APPROVED') && (
                            <button
                              type="button"
                              disabled={busy || isDeletingApp}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    admissionsApi
                                      .markUnderReview(detail.application.id)
                                      .then(() => undefined),
                                  detail.application.status === 'APPROVED'
                                    ? 'Moved approved application to Under Review (student & financial records preserved).'
                                    : 'Marked application Under Review.'
                                )
                              }
                              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs sm:text-sm font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            >
                              <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Mark Under Review</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setShowCorrBox((v) => !v);
                              setShowRejectBox(false);
                            }}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs sm:text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                          >
                            <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Request Correction</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setShowRejectBox((v) => !v);
                              setShowCorrBox(false);
                              setRejectConfirmPostApproval(false);
                            }}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs sm:text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
                          >
                            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setDeleteAppError(null);
                              setDeleteReason('');
                              setDeleteConfirmOpen(true);
                            }}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-rose-600 bg-rose-600 px-3 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2"
                          >
                            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>

                      {detail.application.status === 'APPROVED' && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                          <strong>Approved Admission Protected:</strong>{' '}
                          Status changes or removing this application from the
                          queue will preserve the linked student profile, bed
                          allocation, fee assignments, invoices, payments,
                          uploaded documents, and history.
                        </div>
                      )}

                      {/* Request Correction Box */}
                      {showCorrBox && (
                        <div className="space-y-2.5 rounded-lg bg-amber-50 p-3 text-xs">
                          <p className="font-semibold text-amber-950">
                            Select editable fields (student can ONLY modify checked fields via single-use 48h link):
                          </p>
                          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                            {CORRECTION_FIELD_OPTIONS.map((f) => (
                              <label
                                key={f.key}
                                className="flex items-center gap-1.5 text-slate-800"
                              >
                                <input
                                  type="checkbox"
                                  checked={corrFields.includes(f.key)}
                                  onChange={() => toggleCorrField(f.key)}
                                />
                                {f.label}
                              </label>
                            ))}
                          </div>
                          <textarea
                            required
                            value={corrReason}
                            onChange={(e) => setCorrReason(e.target.value)}
                            placeholder="Explain clearly what the student needs to fix..."
                            rows={2}
                            className="w-full rounded border border-amber-300 bg-white p-2 text-xs"
                          />
                          <button
                            type="button"
                            disabled={
                              busy ||
                              corrFields.length === 0 ||
                              corrReason.trim().length < 5
                            }
                            onClick={() => {
                              setShowCorrBox(false);
                              void runAction(
                                () =>
                                  admissionsApi
                                    .requestCorrection(detail.application.id, {
                                      requestedFields: corrFields,
                                      reason: corrReason,
                                    })
                                    .then(() => undefined),
                                'Correction request recorded and single-use link dispatched.'
                              );
                            }}
                            className="rounded bg-amber-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
                          >
                            Send Single-Use Correction Link
                          </button>
                        </div>
                      )}

                      {/* Reject Box */}
                      {showRejectBox && (
                        <div className="space-y-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs">
                          {detail.application.status === 'APPROVED' && (
                            <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-amber-950">
                              <strong>Post-Approval Rejection Notice:</strong>{' '}
                              This application was previously APPROVED.
                              Rejecting the application record will{' '}
                              <strong>NOT</strong> delete or modify the student
                              profile, bed allocation, invoices, or payment
                              history.
                            </div>
                          )}
                          <textarea
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Enter rejection reason (required)..."
                            rows={2}
                            className="w-full rounded border border-rose-300 bg-white p-2 text-xs"
                          />
                          {detail.application.status === 'APPROVED' && (
                            <label className="flex items-start gap-2 text-rose-950">
                              <input
                                type="checkbox"
                                checked={rejectConfirmPostApproval}
                                onChange={(e) =>
                                  setRejectConfirmPostApproval(e.target.checked)
                                }
                                className="mt-0.5"
                              />
                              <span>
                                I confirm I want to mark this previously
                                approved application as REJECTED while
                                preserving all student and financial records.
                              </span>
                            </label>
                          )}
                          <button
                            type="button"
                            disabled={
                              busy ||
                              rejectReason.trim().length < 5 ||
                              (detail.application.status === 'APPROVED' &&
                                !rejectConfirmPostApproval)
                            }
                            onClick={() => {
                              const isPostApproval =
                                detail.application.status === 'APPROVED';
                              setShowRejectBox(false);
                              setRejectConfirmPostApproval(false);
                              void runAction(
                                () =>
                                  admissionsApi
                                    .rejectApplication(
                                      detail.application.id,
                                      rejectReason,
                                      isPostApproval
                                    )
                                    .then(() => undefined),
                                'Application rejected.'
                              );
                            }}
                            className="rounded bg-rose-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
                          >
                            Confirm Rejection
                          </button>
                        </div>
                      )}

                      {/* Dependent Accommodation & Fee Selection (only for pre-approval review) */}
                      {(detail.application.status === 'PENDING_REVIEW' ||
                        detail.application.status === 'UNDER_REVIEW') && (
                        <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 text-xs sm:text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                            <span className="text-sm font-bold text-slate-900">
                              Live Accommodation Availability
                              {allocOptionsLoading ? ' (Refreshing...)' : ''}
                            </span>
                            <button
                              type="button"
                              disabled={allocOptionsLoading}
                              onClick={() =>
                                void refreshAllocationOptions(
                                  detail.application.id
                                )
                              }
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 text-blue-600 ${allocOptionsLoading ? 'animate-spin' : ''}`}
                              />
                              Refresh Availability
                            </button>
                          </div>

                          {allocOptionsError && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                              {allocOptionsError}
                            </div>
                          )}

                          {allocOptions && !allocOptions.hasAnyEligibleBed && (
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                              <p className="font-semibold">
                                No Suitable Available Bed Found
                              </p>
                              <p className="mt-1">
                                No currently active room/bed satisfies capacity, room status, gender restriction ({detail.application.gender}), and single-gender occupancy policy for this applicant. The application remains safely recoverable in {detail.application.status} until an eligible bed becomes free.
                              </p>
                            </div>
                          )}

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="block text-xs font-semibold text-slate-700">
                              1. Building *
                              <select
                                value={allocBuildingId}
                                onChange={(e) => {
                                  const nextBldId = e.target.value;
                                  setAllocBuildingId(nextBldId);
                                  const bObj = allBuildings.find(
                                    (b) => b.id === nextBldId
                                  );
                                  setAllocFloorLabel(
                                    bObj?.allFloors.length === 1
                                      ? bObj.allFloors[0]!
                                      : ''
                                  );
                                  setAllocRoomIds([]);
                                  setAllocBedIds([]);
                                  setAllocRestoreWarning(null);
                                  setAllocFinalPriceEdited(false);
                                  setAllocFinalPriceRs('');
                                  setAllocPriceAdjustReason('');
                                  setAllocPreview(null);
                                  setPreviewError(null);
                                  setConfirmExplicit(false);
                                  if (detail) {
                                    void refreshAllocationOptions(
                                      detail.application.id
                                    );
                                  }
                                }}
                                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                              >
                                <option value="">Select building...</option>
                                {allBuildings.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name} ({b.eligibleBedsCount} available beds)
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="block text-xs font-semibold text-slate-700">
                              2. Floor *
                              <select
                                disabled={
                                  !allocBuildingId ||
                                  availableFloorsForBuilding.length === 0
                                }
                                value={allocFloorLabel}
                                onChange={(e) => {
                                  setAllocFloorLabel(e.target.value);
                                  setAllocRoomIds([]);
                                  setAllocBedIds([]);
                                  setAllocRestoreWarning(null);
                                  setAllocFinalPriceEdited(false);
                                  setAllocFinalPriceRs('');
                                  setAllocPriceAdjustReason('');
                                  setAllocPreview(null);
                                  setPreviewError(null);
                                  setConfirmExplicit(false);
                                  if (detail) {
                                    void refreshAllocationOptions(
                                      detail.application.id
                                    );
                                  }
                                }}
                                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-50"
                              >
                                <option value="">Select floor...</option>
                                {availableFloorsForBuilding.map((fl) => (
                                  <option key={fl} value={fl}>
                                    {fl}
                                  </option>
                                ))}
                              </select>
                            </label>

                            {allocOptions && !allocOptions.hasAnyEligibleBed && (
                              <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                No eligible vacant beds are currently available for this applicant. Admission confirmation is disabled until an eligible room and vacant bed exist in <strong>Accommodations &amp; Pricing</strong>.
                              </div>
                            )}

                            {selectedBuildingObj &&
                              selectedBuildingObj.eligibleBedsCount === 0 && (
                                <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  <strong>{selectedBuildingObj.name}</strong> currently has 0 eligible rooms or beds. Create rooms/beds inside this building (or map unassigned rooms to this building) under <strong>Accommodations &amp; Pricing</strong>.
                                </div>
                              )}

                            {allocBuildingId &&
                              allocFloorLabel &&
                              eligibleRoomsForFloor.length === 0 && (
                                <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  No rooms available on this floor.
                                </div>
                              )}

                            <div className="sm:col-span-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-700">
                                  <DoorOpen
                                    className="h-3.5 w-3.5 shrink-0 text-slate-600"
                                    aria-hidden="true"
                                  />
                                  <span>3. Select Room *</span>
                                  <span
                                    title="Room options are filtered according to hostel policy and student gender."
                                    aria-label="Room options are filtered according to hostel policy and student gender."
                                    className="inline-flex items-center text-slate-400 hover:text-slate-600 cursor-help"
                                  >
                                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  </span>
                                </span>
                              </div>
                              {allocRestoreWarning && (
                                <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                                  {allocRestoreWarning}
                                </div>
                              )}
                              {!allocBuildingId || !allocFloorLabel ? (
                                <p className="mt-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal text-slate-500">
                                  Select a building and floor first to choose eligible rooms.
                                </p>
                              ) : eligibleRoomsForFloor.length === 0 ? (
                                <p className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-normal text-amber-800">
                                  No eligible rooms available on this floor.
                                </p>
                              ) : (
                                <div
                                  role="group"
                                  aria-label="Select Rooms"
                                  className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                                >
                                  {eligibleRoomsForFloor.map((r) => {
                                    const selected = allocRoomIds.includes(r.id);
                                    return (
                                      <button
                                        key={r.id}
                                        type="button"
                                        role="checkbox"
                                        aria-checked={selected}
                                        onClick={() => {
                                          const nextRoomIds = selected
                                            ? allocRoomIds.filter(
                                                (id) => id !== r.id
                                              )
                                            : [...allocRoomIds, r.id];
                                          setAllocRoomIds(nextRoomIds);
                                          setAllocBedIds((prev) =>
                                            prev.filter((bid) => {
                                              const bed = (
                                                allocOptions?.beds ?? []
                                              ).find((b) => b.id === bid);
                                              return (
                                                bed != null &&
                                                nextRoomIds.includes(bed.roomId)
                                              );
                                            })
                                          );
                                          setAllocRestoreWarning(null);
                                          setAllocFinalPriceEdited(false);
                                          setAllocFinalPriceRs('');
                                          setAllocPriceAdjustReason('');
                                          setAllocPreview(null);
                                          setPreviewError(null);
                                          setConfirmExplicit(false);
                                        }}
                                        className={`flex min-h-[58px] w-full cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                                          selected
                                            ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-500/20'
                                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                                        }`}
                                      >
                                        <span
                                          aria-hidden="true"
                                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                            selected
                                              ? 'border-indigo-600 bg-indigo-600 text-white'
                                              : 'border-slate-400 bg-white'
                                          }`}
                                        >
                                          {selected && <Check className="h-3 w-3" />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                          <span className="block text-xs font-bold text-slate-900">
                                            Room {r.roomNumber}
                                          </span>
                                          <span className="mt-0.5 block text-[11px] font-medium text-slate-600">
                                            {r.roomType} · {r.floorLabel || 'Ground'}
                                          </span>
                                          <span className="mt-0.5 inline-block text-[11px] font-semibold text-emerald-700">
                                            {r.availableBedsCount}/{r.capacity} Available
                                          </span>
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            <div className="sm:col-span-2 text-xs font-semibold text-slate-700">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  4. Available Beds * (Select one or more)
                                </span>
                                {allocRoomIds.length > 0 &&
                                  eligibleBedsForRoom.length > 0 && (
                                  <div className="flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAllocBedIds(
                                          eligibleBedsForRoom.map((b) => b.id)
                                        );
                                        setAllocFinalPriceEdited(false);
                                        setConfirmExplicit(false);
                                      }}
                                      className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                                    >
                                      Select all ({eligibleBedsForRoom.length})
                                    </button>
                                    {allocBedIds.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAllocBedIds([]);
                                          setAllocFinalPriceEdited(false);
                                          setAllocFinalPriceRs('');
                                          setConfirmExplicit(false);
                                        }}
                                        className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {allocRoomIds.length === 0 ? (
                                <p className="mt-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal text-slate-500">
                                  Select one or more rooms first to choose beds.
                                </p>
                              ) : eligibleBedsForRoom.length === 0 ? (
                                <p className="mt-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-normal text-amber-800">
                                  No vacant beds available.
                                </p>
                              ) : (
                                <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {eligibleBedsForRoom.map((b) => {
                                    const checked = allocBedIds.includes(b.id);
                                    return (
                                      <label
                                        key={b.id}
                                        className={`flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors ${
                                          checked
                                            ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-500/20'
                                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                                        }`}
                                      >
                                        <span className="flex items-center gap-2 font-semibold">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) => {
                                              const next = e.target.checked
                                                ? [...allocBedIds, b.id]
                                                : allocBedIds.filter(
                                                    (id) => id !== b.id
                                                  );
                                              setAllocBedIds(next);
                                              setAllocFinalPriceEdited(false);
                                              setConfirmExplicit(false);
                                            }}
                                          />
                                          {b.bedCode}
                                        </span>
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                            b.reservedForThisApplicant
                                              ? 'bg-amber-100 text-amber-900'
                                              : 'bg-emerald-100 text-emerald-800'
                                          }`}
                                        >
                                          {b.reservedForThisApplicant
                                            ? 'Reserved hold'
                                            : 'VACANT'}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                              {allocBedIds.length > 0 && (
                                <p className="mt-1.5 text-xs font-semibold text-indigo-700">
                                  Selected Beds ({allocBedIds.length}):{' '}
                                  {eligibleBedsForRoom
                                    .filter((b) => allocBedIds.includes(b.id))
                                    .map((b) => b.bedCode)
                                    .join(', ')}
                                </p>
                              )}
                            </div>

                            <label className="block text-xs font-semibold text-slate-700">
                              5. Billing Cycle
                              <select
                                value={allocBillingCycle}
                                onChange={(e) => {
                                  setAllocBillingCycle(
                                    e.target.value as BillingCycle
                                  );
                                  setAllocPreview(null);
                                  setPreviewError(null);
                                  setAllocFinalPriceEdited(false);
                                  setConfirmExplicit(false);
                                }}
                                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                              >
                                {CYCLES.map((cy) => (
                                  <option key={cy} value={cy}>
                                    {cy}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="block text-xs font-semibold text-slate-700">
                              6. Residency Start Date *
                              <input
                                type="date"
                                value={allocStartDate}
                                onChange={(e) => {
                                  setAllocStartDate(e.target.value);
                                  setAllocPreview(null);
                                  setPreviewError(null);
                                  setConfirmExplicit(false);
                                }}
                                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                              />
                            </label>
                          </div>

                          {previewBusy && (
                            <p className="flex items-center gap-1 text-slate-500">
                              <Calculator className="h-3.5 w-3.5" /> Calculating
                              live price &amp; payment schedule...
                            </p>
                          )}
                          {previewError && (
                            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                              {previewError}
                            </div>
                          )}

                          {allocPreview && (
                            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-emerald-950">
                                  Live Admission, Accommodation &amp; Fee Review
                                </span>
                              </div>

                              <div className="grid grid-cols-1 gap-2 rounded-lg bg-white p-3 sm:grid-cols-2">
                                <div>
                                  <span className="text-slate-500">
                                    Student
                                  </span>
                                  <p className="font-semibold text-slate-900">
                                    {allocPreview.applicantName} (
                                    {allocPreview.applicationRef})
                                  </p>
                                </div>
                                <div>
                                  <span className="text-slate-500">
                                    Accommodation Selected
                                  </span>
                                  <p className="font-semibold text-slate-900">
                                    {allocPreview.building.name} ·{' '}
                                    {allocPreview.floorLabel} · Room{' '}
                                    {allocPreview.room.roomNumber} (
                                    {allocPreview.room.roomType}) ·{' '}
                                    {allocPreview.selectedBedCount} Bed
                                    {allocPreview.selectedBedCount === 1
                                      ? ''
                                      : 's'}
                                    :{' '}
                                    {allocPreview.beds
                                      .map((b) => b.bedCode)
                                      .join(', ')}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-slate-500">
                                    Pricing Basis &amp; Billing Cycle
                                  </span>
                                  <p className="font-semibold text-slate-900">
                                    {allocPreview.pricingBasis === 'PER_ROOM'
                                      ? 'Per Room'
                                      : 'Per Bed'}{' '}
                                    · {allocPreview.billingCycle}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-slate-500">
                                    Calculated{' '}
                                    {billingCycleWord(allocPreview.billingCycle)}{' '}
                                    Accommodation Price
                                  </span>
                                  <p className="font-semibold text-slate-900">
                                    {formatPaise(
                                      allocPreview.calculatedPricePaise,
                                      allocPreview.currency
                                    )}
                                    {billingCycleSuffix(allocPreview.billingCycle)}
                                    {allocPreview.bedPrices.length > 0 && (
                                      <span className="ml-1 block text-[11px] font-normal text-slate-500">
                                        {allocPreview.bedPrices
                                          .map(
                                            (bp) =>
                                              `${bp.bedCode}: ${formatPaise(bp.amountPaise, allocPreview.currency)}`
                                          )
                                          .join(', ')}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                {/* Simplified Two-Input Pricing + Automatic First-Month Payment Summary */}
                                {(() => {
                                  const advTrimmed =
                                    allocRequestedAdvanceRs.trim();
                                  const advNumeric =
                                    advTrimmed === '' ? 0 : Number(advTrimmed);
                                  const isAdvanceValid =
                                    advTrimmed === '' ||
                                    (Number.isFinite(advNumeric) &&
                                      advNumeric >= 0);
                                  const parsedAdvancePaise = isAdvanceValid
                                    ? Math.round(advNumeric * 100)
                                    : 0;

                                  const priceTrimmed = allocFinalPriceRs.trim();
                                  const priceNumeric =
                                    priceTrimmed === ''
                                      ? allocPreview.calculatedPricePaise / 100
                                      : Number(priceTrimmed);
                                  const isFinalPriceValid =
                                    !allocFinalPriceEdited ||
                                    (priceTrimmed !== '' &&
                                      Number.isFinite(priceNumeric) &&
                                      priceNumeric >= 0);
                                  const liveFinalPricePaise =
                                    allocFinalPriceEdited
                                      ? isFinalPriceValid
                                        ? Math.round(priceNumeric * 100)
                                        : allocPreview.finalPricePaise
                                      : allocPreview.calculatedPricePaise;

                                  const firstMonthTotalPaise =
                                    parsedAdvancePaise + liveFinalPricePaise;
                                  const isPriceAdjusted =
                                    liveFinalPricePaise !==
                                    allocPreview.calculatedPricePaise;

                                  return (
                                    <>
                                      <div className="sm:col-span-2 space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                                          <div className="min-w-0">
                                            <label
                                              htmlFor="requested-advance-input"
                                              className="block text-[11px] sm:text-xs font-semibold text-slate-700 leading-tight"
                                            >
                                              Requested Advance Amount (₹)
                                            </label>
                                            <input
                                              id="requested-advance-input"
                                              type="number"
                                              min="0"
                                              step="0.01"
                                              value={allocRequestedAdvanceRs}
                                              onChange={(e) => {
                                                setAllocRequestedAdvanceRs(
                                                  e.target.value
                                                );
                                                setConfirmExplicit(false);
                                              }}
                                              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
                                            />
                                            {!isAdvanceValid && (
                                              <p className="mt-1 text-[11px] font-medium text-rose-700">
                                                Enter a valid non-negative advance amount.
                                              </p>
                                            )}
                                          </div>

                                          <div className="min-w-0">
                                            <label
                                              htmlFor="final-agreed-price-input"
                                              className="block text-[11px] sm:text-xs font-semibold text-slate-700 leading-tight"
                                            >
                                              Final Agreed{' '}
                                              {billingCycleWord(
                                                allocPreview.billingCycle
                                              )}{' '}
                                              Price (₹)
                                            </label>
                                            <input
                                              id="final-agreed-price-input"
                                              type="number"
                                              min="0"
                                              step="0.01"
                                              aria-label={`Final Agreed ${billingCycleWord(allocPreview.billingCycle)} Price (₹)`}
                                              value={allocFinalPriceRs}
                                              onChange={(e) => {
                                                setAllocFinalPriceEdited(true);
                                                setAllocFinalPriceRs(
                                                  e.target.value
                                                );
                                                setConfirmExplicit(false);
                                              }}
                                              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
                                            />
                                            {!isFinalPriceValid && (
                                              <p className="mt-1 text-[11px] font-medium text-rose-700">
                                                Enter a valid non-negative monthly price.
                                              </p>
                                            )}
                                          </div>
                                        </div>

                                        {(isPriceAdjusted ||
                                          allocFinalPriceEdited) && (
                                          <div className="flex flex-wrap items-center gap-2">
                                            {isPriceAdjusted && (
                                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                                Custom price applied
                                              </span>
                                            )}
                                            {allocFinalPriceEdited && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setAllocFinalPriceEdited(
                                                    false
                                                  );
                                                  setAllocFinalPriceRs(
                                                    (
                                                      allocPreview.calculatedPricePaise /
                                                      100
                                                    )
                                                      .toFixed(2)
                                                      .replace(/\.00$/, '')
                                                  );
                                                  setAllocPriceAdjustReason('');
                                                  setConfirmExplicit(false);
                                                }}
                                                className="text-[11px] font-medium text-indigo-700 hover:underline cursor-pointer"
                                              >
                                                Reset to calculated
                                              </button>
                                            )}
                                          </div>
                                        )}

                                        {isPriceAdjusted && (
                                          <div>
                                            <label className="block font-medium text-slate-700">
                                              Reason for Price Adjustment *
                                            </label>
                                            <textarea
                                              rows={2}
                                              required
                                              placeholder="e.g. Special concession due to student's financial situation."
                                              value={allocPriceAdjustReason}
                                              onChange={(e) => {
                                                setAllocPriceAdjustReason(
                                                  e.target.value
                                                );
                                                setConfirmExplicit(false);
                                              }}
                                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                                            />
                                            {!allocPriceAdjustReason.trim() && (
                                              <p className="mt-1 text-[11px] font-medium text-rose-700">
                                                A reason is required whenever the final agreed price differs from the calculated price.
                                              </p>
                                            )}
                                          </div>
                                        )}

                                        <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-white p-3 text-xs">
                                          <div className="flex items-start justify-between gap-2">
                                            <div>
                                              <span className="font-semibold text-slate-800">
                                                Advance Amount
                                              </span>
                                              <p className="text-[11px] text-slate-500">
                                                First month only.
                                              </p>
                                            </div>
                                            <span className="font-semibold text-slate-900">
                                              {formatPaise(
                                                parsedAdvancePaise,
                                                allocPreview.currency
                                              )}
                                            </span>
                                          </div>

                                          <div className="flex items-start justify-between gap-2">
                                            <div>
                                              <span className="font-semibold text-slate-800">
                                                Monthly Rent
                                              </span>
                                              <p className="text-[11px] text-slate-500">
                                                Recurring according to the selected billing cycle.
                                              </p>
                                            </div>
                                            <span className="font-semibold text-slate-900">
                                              {formatPaise(
                                                liveFinalPricePaise,
                                                allocPreview.currency
                                              )}
                                              {billingCycleSuffix(
                                                allocPreview.billingCycle
                                              )}
                                            </span>
                                          </div>

                                          <div className="flex items-center justify-between gap-2 border-t border-emerald-100 pt-2">
                                            <span className="font-bold text-emerald-950">
                                              Total First-Month Payment
                                            </span>
                                            <span className="text-sm font-bold text-emerald-700">
                                              {formatPaise(
                                                firstMonthTotalPaise,
                                                allocPreview.currency
                                              )}
                                            </span>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="sm:col-span-2 flex items-center justify-between gap-2">
                                        <span className="text-slate-500">
                                          Residency Start Date
                                        </span>
                                        <p className="font-medium text-slate-900">
                                          {allocPreview.startDate}
                                        </p>
                                      </div>
                                      <div className="sm:col-span-2 flex items-center justify-between gap-2">
                                        <span className="text-slate-500">
                                          Next Monthly Payment Date
                                        </span>
                                        <p className="font-semibold text-emerald-900">
                                          {allocPreview.nextMonthlyPaymentDate ||
                                            computeNextMonthlyPaymentDate(
                                              allocPreview.startDate,
                                              1
                                            )}
                                        </p>
                                      </div>
                                    </>
                                  );
                                })()}
                              </div>

                              <label className="flex items-start gap-2 rounded-lg bg-white/80 p-2.5 font-medium text-emerald-950">
                                <input
                                  type="checkbox"
                                  checked={confirmExplicit}
                                  onChange={(e) =>
                                    setConfirmExplicit(e.target.checked)
                                  }
                                />
                                <span>
                                  Confirm approval, occupy{' '}
                                  {allocPreview.selectedBedCount} bed
                                  {allocPreview.selectedBedCount === 1
                                    ? ''
                                    : 's'}{' '}
                                  (
                                  {allocPreview.beds
                                    .map((b) => b.bedCode)
                                    .join(', ')}
                                  ), and send single-use Student Portal invitation email now.
                                </span>
                              </label>

                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  !confirmExplicit ||
                                  !allocOptions?.hasAnyEligibleBed ||
                                  (allocRequestedAdvanceRs.trim() !== '' &&
                                    (!Number.isFinite(
                                      Number(allocRequestedAdvanceRs.trim())
                                    ) ||
                                      Number(allocRequestedAdvanceRs.trim()) <
                                        0)) ||
                                  (allocFinalPriceEdited &&
                                    (allocFinalPriceRs.trim() === '' ||
                                      !Number.isFinite(
                                        Number(allocFinalPriceRs.trim())
                                      ) ||
                                      Number(allocFinalPriceRs.trim()) < 0)) ||
                                  (allocPreview.finalPricePaise !==
                                    allocPreview.calculatedPricePaise &&
                                    !allocPriceAdjustReason.trim())
                                }
                                onClick={() =>
                                  void runAction(async () => {
                                    const advRaw =
                                      allocRequestedAdvanceRs.trim();
                                    const advPaise =
                                      advRaw === ''
                                        ? 0
                                        : Math.round(Number(advRaw) * 100);
                                    const res =
                                      await admissionsApi.confirmAdmissionAndAllocateBed(
                                        detail.application.id,
                                        {
                                          buildingId: allocBuildingId,
                                          floorLabel: allocFloorLabel || null,
                                          roomId: primaryAllocRoomId,
                                          bedIds: allocBedIds,
                                          billingCycle: allocBillingCycle,
                                          startDate: allocStartDate,
                                          finalPricePaise:
                                            allocFinalPriceEdited &&
                                            allocFinalPriceRs.trim() !== ''
                                              ? Math.round(
                                                  Number(
                                                    allocFinalPriceRs.trim()
                                                  ) * 100
                                                )
                                              : undefined,
                                          priceAdjustmentReason:
                                            allocPreview.finalPricePaise !==
                                              allocPreview.calculatedPricePaise
                                              ? allocPriceAdjustReason.trim()
                                              : undefined,
                                          requestedAdvancePaise: advPaise,
                                          confirmExplicit: true,
                                          idempotencyKey: `ui-confirm:${detail.application.id}`,
                                        }
                                      );
                                    clearAllocDraft(detail.application.id);
                                    if (res.credentials) {
                                      setOneTimeCredentials({
                                        applicationId: detail.application.id,
                                        username: res.credentials.username,
                                        temporaryPassword:
                                          res.credentials.temporaryPassword,
                                      });
                                    }
                                    if (
                                      res.invitation?.deliveryStatus === 'FAILED'
                                    ) {
                                      onError?.(
                                        `Admission confirmed & Bed allocated (${res.studentCode}), but invitation email failed: ${res.invitation.deliveryErrorSafe ?? 'Check Resend integration'}.`
                                      );
                                    }
                                  }, 'Confirmed Admission, Allocated Bed & Triggered Invitation!')
                                }
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                              >
                                <ShieldCheck className="h-4 w-4" />
                                Confirm Admission &amp; Allocate Bed
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Reissue Expired Correction Link */}
                  {detail.application.status === 'CORRECTION_REQUESTED' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs">
                      <div>
                        <p className="font-semibold text-amber-950">
                          Awaiting Student Resubmission
                        </p>
                        <p className="text-amber-800">
                          Fields:{' '}
                          {detail.correctionRequests[0]?.requestedFieldsJson.join(
                            ', '
                          ) ?? 'Selected fields'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              admissionsApi
                                .reissueCorrection(detail.application.id)
                                .then(() => undefined),
                            'Reissued new single-use 48h correction link.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                      >
                        <Mail className="h-3.5 w-3.5" /> Reissue Correction Link
                      </button>
                    </div>
                  )}

                  {/* Approved -> Confirmed Accommodation, Invoice & Student Invitation Status */}
                  {detail.application.status === 'APPROVED' && (
                    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="flex items-center gap-1.5 font-semibold text-emerald-950">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            Approved &amp; Bed Allocated
                          </p>
                          <p className="mt-0.5 text-emerald-800">
                            {detail.linkedStudent?.currentAllocation
                              ? `${detail.linkedStudent.currentAllocation.buildingName ?? 'Hostel'} · Room ${detail.linkedStudent.currentAllocation.roomNumber} · Bed ${detail.linkedStudent.currentAllocation.bedCode} (from ${detail.linkedStudent.currentAllocation.effectiveFrom})`
                              : 'Accommodation allocation recorded.'}
                          </p>
                          {detail.linkedStudent && (
                            <p className="mt-0.5 font-mono text-[11px] text-emerald-900">
                              Student Code: {detail.linkedStudent.studentCode} · Account: {detail.linkedStudent.accountStatus}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Unified Student Login Credentials Section (no nested cards) */}
                      {detail.linkedStudent && (
                        <div className="divide-y divide-slate-100 rounded-xl border border-emerald-200 bg-white p-3.5 sm:p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                              <KeyRound className="h-4 w-4 shrink-0 text-emerald-700" />
                              Student Login Credentials
                            </span>
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">
                              {detail.linkedStudent.accountStatus === 'ACTIVE'
                                ? detail.linkedStudent.mustResetPassword
                                  ? 'Active · First-Login Password Change Required'
                                  : 'Active'
                                : detail.invitations[0]?.deliveryStatus ===
                                    'FAILED'
                                  ? 'Delivery Failed'
                                  : 'Invitation Pending'}
                            </span>
                          </div>

                          {/* 1. Student Login */}
                          <div className="space-y-2 py-3">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Student Login
                            </span>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <span className="min-w-0 break-all font-mono text-xs text-slate-800">
                                {studentLoginUrl}
                              </span>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(
                                      studentLoginUrl
                                    );
                                    onSuccess?.('Student login link copied.');
                                  }}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <Copy className="h-3.5 w-3.5 shrink-0" />
                                  Copy Login Link
                                </button>
                                <a
                                  href={studentLoginPath}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-700 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                                >
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                                  Open Login Page
                                </a>
                              </div>
                            </div>
                          </div>

                          {/* 2. Student Account */}
                          <div className="space-y-2 py-3">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              Student Account
                            </span>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="block text-[11px] text-slate-500">
                                  Username (Student Code)
                                </span>
                                <span className="break-all font-mono text-sm font-bold text-slate-900">
                                  {detail.linkedStudent.studentCode}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(
                                    detail.linkedStudent!.studentCode
                                  );
                                  onSuccess?.('Student username copied.');
                                }}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Copy className="h-3.5 w-3.5 shrink-0" />
                                Copy Username
                              </button>
                            </div>
                          </div>

                          {/* 3. Student Password Management */}
                          <div className="space-y-2.5 py-3">
                            <div>
                              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                Student Password Management
                              </span>
                              <p className="mt-0.5 text-xs text-slate-600">
                                Assign a temporary password. Student must set
                                their own permanent password on first login.
                              </p>
                            </div>

                            {oneTimeCredentials?.applicationId ===
                              detail.application.id && (
                              <div className="flex flex-col gap-2 border-l-2 border-amber-400 bg-amber-50/70 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <p className="text-[11px] font-bold text-amber-950">
                                    One-Time Temporary Password (Shown Once)
                                  </p>
                                  <p className="mt-0.5 break-all font-mono text-sm font-bold text-slate-900">
                                    {oneTimeCredentials.temporaryPassword}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-amber-900">
                                    Share this securely with the student. It
                                    cannot be retrieved again once dismissed.
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(
                                        oneTimeCredentials.temporaryPassword
                                      );
                                      onSuccess?.('Temporary password copied.');
                                    }}
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5 shrink-0" />
                                    Copy Password
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOneTimeCredentials(null)}
                                    className="text-xs font-medium text-amber-900 underline cursor-pointer"
                                  >
                                    Dismiss
                                  </button>
                                </div>
                              </div>
                            )}

                            {detail.linkedStudent.residencyStatus ===
                              'ACTIVE' &&
                            detail.linkedStudent.currentAllocation ? (
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(async () => {
                                        const res =
                                          await admissionsApi.resetStudentPassword(
                                            detail.application.id
                                          );
                                        setManualTempPassword('');
                                        setShowManualTempPassword(false);
                                        setOneTimeCredentials({
                                          applicationId: detail.application.id,
                                          username: res.username,
                                          temporaryPassword:
                                            res.temporaryPassword,
                                        });
                                        if (res.deliveryStatus === 'FAILED') {
                                          onError?.(
                                            `Password reset succeeded, but email failed: ${res.deliveryErrorSafe ?? 'Check Resend integration'}.`
                                          );
                                        }
                                      }, 'Generated new temporary password (active sessions revoked).')
                                    }
                                    className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 sm:w-auto cursor-pointer"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                                    Generate Temporary Password
                                  </button>
                                </div>

                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                  <div className="relative flex-1 min-w-0">
                                    <input
                                      type={
                                        showManualTempPassword
                                          ? 'text'
                                          : 'password'
                                      }
                                      value={manualTempPassword}
                                      onChange={(e) =>
                                        setManualTempPassword(e.target.value)
                                      }
                                      placeholder="Set Temporary Password (min 8 chars)"
                                      autoComplete="new-password"
                                      className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      aria-label={
                                        showManualTempPassword
                                          ? 'Hide temporary password'
                                          : 'Show temporary password'
                                      }
                                      onClick={() =>
                                        setShowManualTempPassword((v) => !v)
                                      }
                                      className="absolute inset-y-0 right-2 flex items-center text-slate-500 hover:text-slate-700"
                                    >
                                      {showManualTempPassword ? (
                                        <EyeOff className="h-3.5 w-3.5" />
                                      ) : (
                                        <Eye className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={
                                      busy ||
                                      manualTempPassword.trim().length < 8
                                    }
                                    onClick={() =>
                                      void runAction(async () => {
                                        const res =
                                          await admissionsApi.resetStudentPassword(
                                            detail.application.id,
                                            {
                                              temporaryPassword:
                                                manualTempPassword,
                                            }
                                          );
                                        setManualTempPassword('');
                                        setShowManualTempPassword(false);
                                        setOneTimeCredentials({
                                          applicationId: detail.application.id,
                                          username: res.username,
                                          temporaryPassword:
                                            res.temporaryPassword,
                                        });
                                        if (res.deliveryStatus === 'FAILED') {
                                          onError?.(
                                            `Temporary password assigned, but email failed: ${res.deliveryErrorSafe ?? 'Check Resend integration'}.`
                                          );
                                        }
                                      }, 'Assigned new temporary password (active sessions revoked).')
                                    }
                                    className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto cursor-pointer"
                                  >
                                    <KeyRound className="h-3.5 w-3.5 shrink-0" />
                                    Assign/Reset Password
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-500">
                                Password management is only available for active
                                residents with a current bed allocation.
                              </p>
                            )}
                          </div>

                          {/* 4. Invitation */}
                          <div className="flex flex-col gap-2 pt-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                Invitation
                              </span>
                              <span className="block break-words text-xs font-medium text-slate-800">
                                {detail.invitations[0]
                                  ? `${detail.invitations[0].deliveryStatus}${
                                      detail.invitations[0].lastAttemptAt
                                        ? ` · Last attempt: ${new Date(
                                            detail.invitations[0].lastAttemptAt
                                          ).toLocaleString()}`
                                        : ''
                                    }`
                                  : 'Not dispatched yet'}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction(async () => {
                                  const res =
                                    await admissionsApi.createOrResendInvitation(
                                      detail.application.id
                                    );
                                  if (res.deliveryStatus === 'FAILED') {
                                    onError?.(
                                      `Invitation email retry failed: ${res.deliveryErrorSafe ?? 'Check Resend integration'}.`
                                    );
                                  }
                                }, 'Re-dispatched Student Portal Invitation.')
                              }
                              className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 sm:w-auto shrink-0 cursor-pointer"
                            >
                              <UserCheck className="h-3.5 w-3.5 shrink-0" />
                              Resend Invitation / Retry Delivery
                            </button>
                          </div>
                        </div>
                      )}

                      {detail.linkedInvoices.length > 0 && (
                        <div className="space-y-1.5">
                          {detail.linkedInvoices.map((inv) => (
                            <div
                              key={inv.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2"
                            >
                              <span className="flex items-center gap-1.5">
                                <CreditCard className="h-3.5 w-3.5 text-slate-500" />
                                Invoice{' '}
                                <strong>{inv.invoiceNumber ?? inv.id}</strong> (
                                {inv.billingPeriodLabel}) · Due {inv.dueDate}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {formatPaise(inv.amountDuePaise, inv.currency)} (
                                {inv.status})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {detail.invitations.length > 0 && (
                        <div className="space-y-1.5">
                          {detail.invitations.map((inv) => (
                            <div
                              key={inv.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2"
                            >
                              <span>
                                Invited <strong>{inv.email}</strong> · Attempts:{' '}
                                {inv.attemptCount} · Expires{' '}
                                {new Date(inv.expiresAt).toLocaleString()}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  inv.usedAt
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : inv.deliveryStatus === 'SENT'
                                      ? 'bg-blue-100 text-blue-800'
                                      : inv.deliveryStatus === 'FAILED'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {inv.usedAt
                                  ? 'ACTIVATED'
                                  : inv.revokedAt
                                    ? 'SUPERSEDED'
                                    : inv.deliveryStatus}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Audit & Version Diff History */}
                  <section aria-label="Audit Trail">
                    <h4 className="text-base font-bold text-slate-900">
                      Audit Trail &amp; Version History ({detail.history.length})
                    </h4>
                    <div className="mt-3 space-y-2.5">
                      {detail.history.map((h) => (
                        <div
                          key={h.id}
                          className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm sm:text-base"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">
                              Version {h.versionNumber} · {h.eventType} ({h.actorType})
                            </span>
                            <span className="text-sm font-medium text-slate-700">
                              {new Date(h.createdAt).toLocaleString()}
                            </span>
                          </div>
                          {h.notes && (
                            <p className="mt-1.5 text-sm sm:text-base text-slate-800">
                              {h.notes}
                            </p>
                          )}
                          {h.previousValuesJson && h.newValuesJson && (
                            <div className="mt-2 grid grid-cols-1 gap-2 rounded bg-white p-2.5 sm:grid-cols-2">
                              <div>
                                <p className="font-semibold text-slate-500">
                                  Previous Values
                                </p>
                                <dl className="mt-1 space-y-0.5 text-[11px]">
                                  {getReadableAuditEntries(
                                    h.previousValuesJson
                                  ).map((entry) => (
                                    <div
                                      key={entry.key}
                                      className="flex justify-between gap-2 text-rose-700"
                                    >
                                      <dt className="font-medium text-slate-600">
                                        {entry.label}:
                                      </dt>
                                      <dd className="text-right font-semibold">
                                        {entry.value}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                              <div>
                                <p className="font-semibold text-slate-500">
                                  Updated Values
                                </p>
                                <dl className="mt-1 space-y-0.5 text-[11px]">
                                  {getReadableAuditEntries(
                                    h.newValuesJson
                                  ).map((entry) => (
                                    <div
                                      key={entry.key}
                                      className="flex justify-between gap-2 text-emerald-700"
                                    >
                                      <dt className="font-medium text-slate-600">
                                        {entry.label}:
                                      </dt>
                                      <dd className="text-right font-semibold">
                                        {entry.value}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Uploaded Document Image Preview Modal (Expanded + Minimized States) */}
      {previewDoc && !previewMinimized && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="document-preview-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-3 sm:p-6"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <h3
                  id="document-preview-title"
                  className="text-sm sm:text-base font-bold text-slate-900 truncate"
                >
                  {previewDoc.docKind.replace('_', ' ')}
                </h3>
                <p className="text-xs text-slate-600 truncate">
                  {previewDoc.fileName} · {(previewDoc.fileSizeBytes / 1024).toFixed(0)} KB
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewMinimized(true)}
                  aria-label="Minimize document preview"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Minimize</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label="Close document preview"
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
            </div>

            <div className="flex min-h-[240px] flex-1 items-center justify-center overflow-auto bg-slate-100 p-3 sm:p-4">
              {previewLoadError ? (
                <div className="text-center text-sm text-slate-700">
                  <p className="font-semibold">Unable to render image preview.</p>
                  <a
                    href={previewDoc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 font-semibold text-indigo-700 hover:underline"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Open Original Document
                  </a>
                </div>
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.docKind}
                  onError={() => setPreviewLoadError(true)}
                  className="max-h-[65vh] max-w-full w-auto h-auto rounded-lg object-contain"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3">
              <a
                href={previewDoc.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Open / Download
              </a>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Application
              </button>
            </div>
          </div>
        </div>
      )}

      {previewDoc && previewMinimized && (
        <div
          role="region"
          aria-label="Minimized document preview"
          className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border border-slate-300 bg-white p-2.5 shadow-xl"
        >
          <img
            src={previewDoc.url}
            alt={previewDoc.docKind}
            className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
          />
          <div className="min-w-0 max-w-[160px] sm:max-w-[220px]">
            <p className="truncate text-xs font-bold text-slate-900">
              {previewDoc.docKind.replace('_', ' ')}
            </p>
            <p className="truncate text-[11px] text-slate-600">
              {previewDoc.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPreviewMinimized(false)}
            aria-label="Restore document preview"
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Expand</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewDoc(null)}
            aria-label="Close minimized preview"
            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Campaign QR Rotate Confirmation Dialog */}
      {campaignRotateTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rotate-campaign-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-indigo-700">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100">
                  <RotateCcw className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="rotate-campaign-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    Rotate Campaign QR
                  </h3>
                  <p className="text-xs font-medium text-slate-600">
                    {campaignRotateTarget.campaignName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setCampaignRotateTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Rotating generates a brand-new registration link for this campaign. The previous QR code and registration link will stop working immediately, while existing submissions remain intact.
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCampaignRotateTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmRotateCampaign()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Confirm Rotate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Campaign QR Delete Confirmation Dialog */}
      {campaignDeleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-campaign-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="delete-campaign-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    Delete Campaign QR
                  </h3>
                  <p className="text-xs font-medium text-slate-600">
                    {campaignDeleteTarget.campaignName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingCampaign}
                onClick={() => {
                  setCampaignDeleteTarget(null);
                  setDeleteCampaignError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p>
                Deleting <strong>{campaignDeleteTarget.campaignName}</strong>{' '}
                will permanently remove this campaign QR from the directory and
                its registration link will stop working immediately.
              </p>
              <p>
                Existing student applications, student profiles, bed
                allocations, and financial records will remain completely
                preserved.
              </p>
            </div>

            {deleteCampaignError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                {deleteCampaignError}
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isDeletingCampaign}
                onClick={() => {
                  setCampaignDeleteTarget(null);
                  setDeleteCampaignError(null);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingCampaign}
                onClick={() => void handleConfirmDeleteCampaign()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isDeletingCampaign ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Application Soft-Delete Confirmation Dialog */}
      {deleteConfirmOpen && detail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-application-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="delete-application-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    Delete Application
                  </h3>
                  <p className="text-xs font-medium text-slate-600">
                    {detail.application.fullName} ·{' '}
                    {detail.application.applicationRef}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingApp}
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteAppError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p>
                Remove this application from the normal Applications Queue. The
                student&apos;s profile, accommodation, invoices, financial
                records, uploaded documents and history will remain preserved.
              </p>
            </div>

            <label className="mt-3 block text-xs font-medium text-slate-700">
              Deletion Reason (optional)
              <input
                type="text"
                value={deleteReason}
                disabled={isDeletingApp}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Duplicate test submission or applicant withdrew"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </label>

            {deleteAppError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                {deleteAppError}
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isDeletingApp}
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteAppError(null);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingApp}
                onClick={() => void handleConfirmDeleteApplication()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isDeletingApp ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
