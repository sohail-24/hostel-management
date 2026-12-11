import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';

function localIsoToday(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
import QRCode from 'qrcode';
import {
  AlertTriangle,
  BedDouble,
  Bell,
  Calculator,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Mail,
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
      return 'bg-emerald-100 text-emerald-800';
    case 'REJECTED':
      return 'bg-rose-100 text-rose-800';
    case 'CORRECTION_REQUESTED':
      return 'bg-amber-100 text-amber-800';
    case 'UNDER_REVIEW':
      return 'bg-blue-100 text-blue-800';
    default:
      return 'bg-slate-100 text-slate-800';
  }
}

function QrPreviewTile({
  url,
  label,
}: {
  readonly url: string;
  readonly label: string;
}) {
  const [pngUrl, setPngUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: 240,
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
  }, [url]);

  const handleDownload = async () => {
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
  };

  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
      {pngUrl ? (
        <img
          src={pngUrl}
          alt={`QR Code for ${label}`}
          className="h-36 w-36 rounded border border-slate-100"
        />
      ) : (
        <div className="flex h-36 w-36 items-center justify-center rounded bg-slate-100 text-xs text-slate-400">
          Rendering QR...
        </div>
      )}
      <button
        type="button"
        onClick={() => void handleDownload()}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
      >
        <Download className="h-3 w-3" /> Download PNG
      </button>
    </div>
  );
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
  const [busy, setBusy] = useState(false);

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

  // Selected Application Detail
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const [allocRoomId, setAllocRoomId] = useState('');
  const [allocBedIds, setAllocBedIds] = useState<string[]>([]);
  const [allocBillingCycle, setAllocBillingCycle] =
    useState<BillingCycle>('MONTHLY');
  const [allocFinalPriceRs, setAllocFinalPriceRs] = useState('');
  const [allocFinalPriceEdited, setAllocFinalPriceEdited] = useState(false);
  const [allocPriceAdjustReason, setAllocPriceAdjustReason] = useState('');
  const [allocStartDate, setAllocStartDate] = useState(() => localIsoToday(0));
  const [allocDueDate, setAllocDueDate] = useState(() => localIsoToday(7));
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
  const [approveNotes, setApproveNotes] = useState('');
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
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [isDeletingApp, setIsDeletingApp] = useState(false);
  const [deleteAppError, setDeleteAppError] = useState<string | null>(null);

  const unreadAlerts = useMemo(
    () => alerts.filter((a) => !a.isRead),
    [alerts]
  );

  const loadQrOverview = useCallback(async () => {
    try {
      const data = await admissionsApi.getQrOverview();
      setPermanentQr(data.permanentQr);
      setPermanentHistory(data.permanentHistory);
      setCampaigns(data.campaigns);
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : 'Unable to load QR codes.'
      );
    }
  }, [admissionsApi, onError]);

  const loadApplications = useCallback(async () => {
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
      onError?.(
        err instanceof Error ? err.message : 'Unable to load applications.'
      );
    }
  }, [admissionsApi, statusFilter, sourceFilter, searchInput, page, onError]);

  const handleConfirmDeleteApplication = async () => {
    if (!detail || isDeletingApp) return;
    const deletingId = detail.application.id;
    const deletingName = detail.application.fullName;
    const deletingRef = detail.application.applicationRef;

    setIsDeletingApp(true);
    setDeleteAppError(null);
    try {
      await admissionsApi.deleteApplication(deletingId, deleteReason);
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

      const nextApp = refreshed.items[0] ?? null;
      if (nextApp) {
        setSelectedId(nextApp.id);
      } else {
        setSelectedId(null);
        setDetail(null);
      }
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
          setAllocBuildingId('');
          setAllocFloorLabel('');
          setAllocRoomId('');
          setAllocBedIds([]);
          setAllocFinalPriceRs('');
          setAllocFinalPriceEdited(false);
          setAllocPriceAdjustReason('');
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
    [admissionsApi, onError]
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
        setAllocRoomId((prevRoom) => {
          if (!prevRoom) return '';
          return opts.rooms.some((r) => r.id === prevRoom && r.isEligible)
            ? prevRoom
            : '';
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
      (b) => b.isEligible && b.roomId === allocRoomId
    );
  }, [allocOptions, allocRoomId]);

  const triggerPreview = useCallback(async () => {
    const reqSeq = ++previewRequestSeqRef.current;
    if (
      !detail ||
      !allocBuildingId ||
      !allocRoomId ||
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
          roomId: allocRoomId,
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
    allocRoomId,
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
      allocRoomId &&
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
    allocRoomId,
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

  const toggleCorrField = (key: string) => {
    setCorrFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Student Admissions &amp; QR Registration
          </h2>
          <p className="text-xs text-slate-500">
            Manage QR posters &amp; admission campaigns, review applications, handle field-locked corrections, and invite approved students before bed allocation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setSubTab('applications')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                subTab === 'applications'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Applications Queue ({counts.pendingReview + counts.underReview})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('qr')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                subTab === 'qr'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              QR Management
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void loadQrOverview();
              void loadApplications();
              void onRefreshWorkspace();
              if (selectedId) {
                void loadDetail(selectedId);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Unread Admin Alerts (Correction resubmissions, etc.) */}
      {unreadAlerts.length > 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-900">
            <Bell className="h-4 w-4" />
            <span>
              {unreadAlerts.length} Unread Admission Alert
              {unreadAlerts.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="mt-2 space-y-2">
            {unreadAlerts.slice(0, 4).map((al) => (
              <div
                key={al.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs shadow-sm"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {al.title}:
                  </span>{' '}
                  <span className="text-slate-700">{al.message}</span>
                </div>
                <div className="flex items-center gap-2">
                  {al.entityType === 'student_applications' && al.entityId && (
                    <button
                      type="button"
                      onClick={() => {
                        setSubTab('applications');
                        setSelectedId(al.entityId);
                      }}
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      Inspect
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        () =>
                          admissionsApi
                            .markAdminAlertRead(al.id)
                            .then(() => undefined),
                        'Marked alert as read.'
                      )
                    }
                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                  >
                    Mark read
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'qr' ? (
        <div className="space-y-6">
          {/* Permanent Hostel Registration QR */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-slate-800" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Permanent Hostel Registration QR
                  </h3>
                  {permanentQr && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        permanentQr.status === 'ACTIVE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : permanentQr.status === 'PAUSED'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {permanentQr.status}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Always-on intake poster QR. Pausing stops submissions immediately while preserving the link; rotating revokes the old link and issues a new token.
                </p>
              </div>
            </div>

            {permanentQr && (
              <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-center">
                <QrPreviewTile
                  url={buildPublicActionUrl(
                    `/register/${permanentQr.publicToken}`,
                    hostelSlug
                  )}
                  label={`${hostelSlug ?? 'hostel'}-permanent`}
                />
                <div className="flex-1 space-y-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      Public Registration URL
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <code className="max-w-full break-all rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-800">
                        {buildPublicActionUrl(
                          `/register/${permanentQr.publicToken}`,
                          hostelSlug
                        )}
                      </code>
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
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                      <a
                        href={buildPublicActionUrl(
                          `/register/${permanentQr.publicToken}`,
                          hostelSlug
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open Form
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">Submissions</span>
                      <p className="mt-0.5 text-base font-bold text-slate-900">
                        {permanentQr.submissionCount}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">Last Submission</span>
                      <p className="mt-0.5 font-medium text-slate-900">
                        {permanentQr.lastSubmittedAt
                          ? new Date(
                              permanentQr.lastSubmittedAt
                            ).toLocaleDateString()
                          : 'None yet'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">Prior Rotations</span>
                      <p className="mt-0.5 font-medium text-slate-900">
                        {Math.max(0, permanentHistory.length - 1)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {permanentQr.status === 'ACTIVE' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleUpdateQrStatus(permanentQr.id, 'PAUSED')
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        <PauseCircle className="h-3.5 w-3.5" /> Pause QR
                      </button>
                    ) : (
                      permanentQr.status === 'PAUSED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleUpdateQrStatus(permanentQr.id, 'ACTIVE')
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <PlayCircle className="h-3.5 w-3.5" /> Reactivate QR
                        </button>
                      )
                    )}

                    {!confirmRotateOpen ? (
                      <button
                        type="button"
                        onClick={() => setConfirmRotateOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Rotate Permanent QR
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs">
                        <span className="font-medium text-rose-900">
                          Revoke existing printed QR?
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRotatePermanent()}
                          className="rounded bg-rose-700 px-2 py-0.5 font-semibold text-white"
                        >
                          Confirm Rotate
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRotateOpen(false)}
                          className="text-slate-600 hover:underline"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Campaign QRs */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <form
              onSubmit={handleCreateCampaign}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Create Campaign QR
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Launch time-limited intake campaigns (campus fairs, summer batch, walk-in drive).
              </p>
              <div className="mt-3 space-y-2.5">
                <input
                  required
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign Name (Fall 2026 Walk-In)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={campDesc}
                  onChange={(e) => setCampDesc(e.target.value)}
                  placeholder="Applicant-visible description"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <label className="block text-xs text-slate-600">
                  Start Time (optional)
                  <input
                    type="datetime-local"
                    value={campStartsAt}
                    onChange={(e) => setCampStartsAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="block text-xs text-slate-600">
                  Expiry Date &amp; Time *
                  <input
                    type="datetime-local"
                    required
                    value={campExpiresAt}
                    onChange={(e) => setCampExpiresAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </label>
                <input
                  value={campNotes}
                  onChange={(e) => setCampNotes(e.target.value)}
                  placeholder="Internal staff notes (private)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Generate Campaign QR
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Campaign QR Directory ({campaigns.length})
              </h3>
              {campaigns.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">
                  No campaign QRs created yet.
                </p>
              ) : (
                <div className="mt-3 space-y-4">
                  {campaigns.map((camp) => {
                    const campUrl = buildPublicActionUrl(
                      `/register/${camp.publicToken}`,
                      hostelSlug
                    );
                    return (
                      <div
                        key={camp.id}
                        className="flex flex-col gap-4 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center"
                      >
                        <QrPreviewTile
                          url={campUrl}
                          label={camp.campaignName}
                        />
                        <div className="flex-1 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {camp.campaignName}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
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
                            <p className="text-slate-600">{camp.description}</p>
                          )}
                          <p className="text-slate-500">
                            Expires:{' '}
                            {camp.expiresAt
                              ? new Date(camp.expiresAt).toLocaleString()
                              : 'Never'}{' '}
                            · Submissions: <strong>{camp.submissionCount}</strong>
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleCopy(campUrl)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="h-3 w-3" /> Copy Link
                            </button>
                            {camp.status === 'ACTIVE' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdateQrStatus(camp.id, 'PAUSED')
                                }
                                className="rounded border border-amber-300 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50"
                              >
                                Pause
                              </button>
                            )}
                            {camp.status === 'PAUSED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdateQrStatus(camp.id, 'ACTIVE')
                                }
                                className="rounded border border-emerald-300 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50"
                              >
                                Reactivate
                              </button>
                            )}
                            {camp.status !== 'REVOKED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdateQrStatus(camp.id, 'REVOKED')
                                }
                                className="rounded border border-rose-300 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Applications Queue + Detail Workspace */
        <div className="space-y-4">
          {/* Filters */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'ALL', label: 'All' },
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
                    label: `Correction (${counts.correctionRequested})`,
                  },
                  {
                    id: 'APPROVED',
                    label: `Approved & Allocated (${counts.approved})`,
                  },
                  { id: 'REJECTED', label: `Rejected (${counts.rejected})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                      statusFilter === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search name, ref, mobile, email..."
                    className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
                <select
                  value={sourceFilter}
                  onChange={(e) => {
                    setSourceFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="ALL">All Sources</option>
                  <option value="PERMANENT_QR">Permanent QR</option>
                  <option value="CAMPAIGN_QR">Campaign QR</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Queue List */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Applications ({totalApps})
                </h3>
                <div className="flex items-center gap-1 text-xs">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="px-1 text-slate-600">Page {page}</span>
                  <button
                    type="button"
                    disabled={page * 15 >= totalApps}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded border border-slate-300 px-2 py-0.5 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {apps.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    No applications match the current filter.
                  </p>
                ) : (
                  apps.map((app) => {
                    const hasDup = Boolean(
                      app.duplicateWarningJson?.matchingPhone ||
                        app.duplicateWarningJson?.matchingEmail
                    );
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setSelectedId(app.id)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          selectedId === app.id
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {app.fullName}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {app.applicationRef} · v{app.versionNumber}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(
                              app.status
                            )}`}
                          >
                            {app.status}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span>
                            {app.mobile} · {app.email}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                            {app.campaignNameSnapshot || app.sourceType}
                          </span>
                        </div>
                        {hasDup && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <AlertTriangle className="h-3 w-3" /> Potential Duplicate Phone/Email
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Application Detail Panel */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
              {!detail ? (
                <div className="flex h-64 flex-col items-center justify-center text-center text-sm text-slate-500">
                  <FileText className="mb-2 h-8 w-8 text-slate-300" />
                  Select an application on the left to review uploaded documents, audit trail, approve/reject, or invite the student.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          {detail.application.fullName}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                            detail.application.status
                          )}`}
                        >
                          {detail.application.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Ref: <strong>{detail.application.applicationRef}</strong>{' '}
                        · Version {detail.application.versionNumber} · Submitted{' '}
                        {new Date(
                          detail.application.submittedAt
                        ).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Duplicate warning alert */}
                  {(detail.application.duplicateWarningJson?.matchingEmail ||
                    detail.application.duplicateWarningJson?.matchingPhone) && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">
                          Duplicate Candidate Flagged
                        </p>
                        <p>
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

                  {/* Applicant Metadata */}
                  <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-slate-500">Date of Birth</span>
                      <p className="font-medium text-slate-900">
                        {detail.application.dateOfBirth}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Gender</span>
                      <p className="font-medium text-slate-900">
                        {detail.application.gender}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Mobile</span>
                      <p className="font-medium text-slate-900">
                        {detail.application.mobile}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Email</span>
                      <p className="font-medium text-slate-900">
                        {detail.application.email}
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500">
                        Residential Address
                      </span>
                      <p className="font-medium text-slate-900">
                        {detail.application.residentialAddress}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">
                        Identity Document (Masked)
                      </span>
                      <p className="font-medium text-slate-900">
                        {detail.application.identityDocType} ·{' '}
                        <span className="font-mono">
                          {detail.application.identityDocNumberMasked}
                        </span>
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Source Campaign</span>
                      <p className="font-medium text-slate-900">
                        {detail.application.campaignNameSnapshot ||
                          detail.application.sourceType}
                      </p>
                    </div>
                  </div>

                  {/* Authorized Document Viewer */}
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Private Uploaded Documents ({detail.documents.length})
                    </h4>
                    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {detail.documents.map((doc) => {
                        const docUrl = admissionsApi.getDocumentUrl(
                          detail.application.id,
                          doc.id
                        );
                        const isImage = doc.mimeType.startsWith('image/');
                        return (
                          <div
                            key={doc.id}
                            className="rounded-xl border border-slate-200 p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {doc.docKind.replace('_', ' ')}
                              </span>
                              <span className="text-slate-500">
                                {(doc.fileSizeBytes / 1024).toFixed(0)} KB
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-slate-500">
                              {doc.fileName}
                            </p>
                            {isImage && (
                              <img
                                src={docUrl}
                                alt={doc.docKind}
                                className="mt-2 h-28 w-full rounded-lg border border-slate-100 object-cover"
                              />
                            )}
                            <a
                              href={docUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" /> Open{' '}
                              {isImage ? 'Full Size' : 'Document'}
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {(detail.application.status === 'CORRECTION_REQUESTED' ||
                    detail.application.status === 'REJECTED') && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <p className="text-xs text-slate-600">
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
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>
                  )}

                  {/* Combined Review, Allocate & Approve Admission Desk + Post-Approval Management */}
                  {(detail.application.status === 'PENDING_REVIEW' ||
                    detail.application.status === 'UNDER_REVIEW' ||
                    detail.application.status === 'APPROVED') && (
                    <div className="space-y-4 rounded-xl border border-slate-200 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-800">
                          <BedDouble className="h-4 w-4 text-emerald-700" />
                          {detail.application.status === 'APPROVED'
                            ? 'Post-Approval Application Management'
                            : 'Review, Allocate & Approve'}
                        </h4>
                        <div className="flex flex-wrap items-center gap-2">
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
                              className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                            >
                              Mark Under Review
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setShowCorrBox((v) => !v);
                              setShowRejectBox(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" /> Request Correction
                          </button>
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setShowRejectBox((v) => !v);
                              setShowCorrBox(false);
                              setRejectConfirmPostApproval(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                          <button
                            type="button"
                            disabled={busy || isDeletingApp}
                            onClick={() => {
                              setDeleteAppError(null);
                              setDeleteReason('');
                              setDeleteConfirmOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500 bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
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
                        <div className="space-y-3 rounded-xl bg-slate-50 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800">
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
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${allocOptionsLoading ? 'animate-spin' : ''}`}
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
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                              <p className="font-semibold">
                                No Suitable Available Bed Found
                              </p>
                              <p className="mt-1">
                                No currently active room/bed satisfies capacity, room status, gender restriction ({detail.application.gender}), and single-gender occupancy policy for this applicant. The application remains safely recoverable in {detail.application.status} until an eligible bed becomes free.
                              </p>
                            </div>
                          )}

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <label className="text-slate-700">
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
                                  setAllocRoomId('');
                                  setAllocBedIds([]);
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
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                              >
                                <option value="">Select building...</option>
                                {allBuildings.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name} ({b.eligibleBedsCount} available beds)
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="text-slate-700">
                              2. Floor *
                              <select
                                disabled={
                                  !allocBuildingId ||
                                  availableFloorsForBuilding.length === 0
                                }
                                value={allocFloorLabel}
                                onChange={(e) => {
                                  setAllocFloorLabel(e.target.value);
                                  setAllocRoomId('');
                                  setAllocBedIds([]);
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
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:opacity-50"
                              >
                                <option value="">Select floor...</option>
                                {availableFloorsForBuilding.map((fl) => (
                                  <option key={fl} value={fl}>
                                    {fl}
                                  </option>
                                ))}
                              </select>
                            </label>

                            {(allocOptions?.unassignedRoomsNeedingReconciliation
                              ?.length ?? 0) > 0 && (
                              <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                                <strong>Unassigned Legacy Rooms Excluded:</strong>{' '}
                                {allocOptions!.unassignedRoomsNeedingReconciliation!
                                  .map(
                                    (r) =>
                                      `Room ${r.roomNumber} (${r.floorLabel}, ${r.blockName})`
                                  )
                                  .join(', ')}{' '}
                                — assign these rooms to a building under{' '}
                                <strong>Accommodations &amp; Pricing</strong> before allocating them here.
                              </div>
                            )}

                            {allocOptions && !allocOptions.hasAnyEligibleBed && (
                              <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                No eligible vacant beds are currently available for this applicant. Admission confirmation is disabled until an eligible room and vacant bed exist in <strong>Accommodations &amp; Pricing</strong>.
                              </div>
                            )}

                            {selectedBuildingObj &&
                              selectedBuildingObj.eligibleBedsCount === 0 && (
                                <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  <strong>{selectedBuildingObj.name}</strong> currently has 0 eligible rooms or beds. Create rooms/beds inside this building (or map unassigned rooms to this building) under <strong>Accommodations &amp; Pricing</strong>.
                                </div>
                              )}

                            {allocBuildingId &&
                              allocFloorLabel &&
                              eligibleRoomsForFloor.length === 0 && (
                                <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  No rooms available on this floor.
                                </div>
                              )}

                            <label className="text-slate-700">
                              3. Room * (Policy &amp; Gender Filtered)
                              <select
                                disabled={!allocBuildingId || !allocFloorLabel}
                                value={allocRoomId}
                                onChange={(e) => {
                                  setAllocRoomId(e.target.value);
                                  setAllocBedIds([]);
                                  setAllocFinalPriceEdited(false);
                                  setAllocFinalPriceRs('');
                                  setAllocPriceAdjustReason('');
                                  setAllocPreview(null);
                                  setPreviewError(null);
                                  setConfirmExplicit(false);
                                }}
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:opacity-50"
                              >
                                <option value="">Select eligible room...</option>
                                {eligibleRoomsForFloor.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    Room {r.roomNumber} · {r.roomType} (
                                    {r.occupancyPolicy === 'CO_LIVING'
                                      ? 'Co-Living'
                                      : 'Single-Gender'}
                                    {r.genderRestriction
                                      ? ` · ${r.genderRestriction}`
                                      : ''}
                                    ) — {r.availableBedsCount}/{r.capacity} open
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="sm:col-span-2 text-slate-700">
                              <div className="flex items-center justify-between gap-2">
                                <span>
                                  4. Available Beds * (Select one or more)
                                </span>
                                {allocRoomId && eligibleBedsForRoom.length > 0 && (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAllocBedIds(
                                          eligibleBedsForRoom.map((b) => b.id)
                                        );
                                        setAllocFinalPriceEdited(false);
                                        setConfirmExplicit(false);
                                      }}
                                      className="text-[11px] font-medium text-indigo-700 hover:underline"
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
                                        className="text-[11px] font-medium text-slate-500 hover:underline"
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {!allocRoomId ? (
                                <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                                  Select a room first to choose one or more beds.
                                </p>
                              ) : eligibleBedsForRoom.length === 0 ? (
                                <p className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                  No vacant beds available.
                                </p>
                              ) : (
                                <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                                  {eligibleBedsForRoom.map((b) => {
                                    const checked = allocBedIds.includes(b.id);
                                    return (
                                      <label
                                        key={b.id}
                                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                                          checked
                                            ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950'
                                            : 'border-slate-300 bg-white text-slate-700'
                                        }`}
                                      >
                                        <span className="flex items-center gap-2 font-medium">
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
                                        <span className="text-[11px] text-slate-500">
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
                                <p className="mt-1 text-[11px] font-medium text-indigo-700">
                                  Selected Beds ({allocBedIds.length}):{' '}
                                  {eligibleBedsForRoom
                                    .filter((b) => allocBedIds.includes(b.id))
                                    .map((b) => b.bedCode)
                                    .join(', ')}
                                </p>
                              )}
                            </div>

                            <label className="text-slate-700">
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
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                              >
                                {CYCLES.map((cy) => (
                                  <option key={cy} value={cy}>
                                    {cy}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="text-slate-700">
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
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>

                            <label className="text-slate-700">
                              First Invoice Due Date
                              <input
                                type="date"
                                value={allocDueDate}
                                onChange={(e) => setAllocDueDate(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                          </div>

                          <input
                            value={approveNotes}
                            onChange={(e) => setApproveNotes(e.target.value)}
                            placeholder="Optional admission & allocation remarks"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />

                          {previewBusy && (
                            <p className="flex items-center gap-1 text-slate-500">
                              <Calculator className="h-3.5 w-3.5" /> Calculating
                              live price, override &amp; pro-rata...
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
                                {allocPreview.isProRata && (
                                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                                    Pro-Rata ({allocPreview.stayDays}/
                                    {allocPreview.totalPeriodDays} days)
                                  </span>
                                )}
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
                                <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                                  <label className="block font-medium text-slate-700">
                                    Final Agreed{' '}
                                    {billingCycleWord(allocPreview.billingCycle)}{' '}
                                    Price (₹)
                                  </label>
                                  <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      aria-label={`Final Agreed ${billingCycleWord(allocPreview.billingCycle)} Price (₹)`}
                                      value={allocFinalPriceRs}
                                      onChange={(e) => {
                                        setAllocFinalPriceEdited(true);
                                        setAllocFinalPriceRs(e.target.value);
                                        setConfirmExplicit(false);
                                      }}
                                      className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                    />
                                    <span className="text-xs font-medium text-slate-600">
                                      (
                                      {formatPaise(
                                        allocPreview.finalPricePaise,
                                        allocPreview.currency
                                      )}
                                      {billingCycleSuffix(
                                        allocPreview.billingCycle
                                      )}
                                      )
                                    </span>
                                    {allocPreview.finalPricePaise !==
                                      allocPreview.calculatedPricePaise && (
                                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                        Custom price applied
                                      </span>
                                    )}
                                    {allocFinalPriceEdited && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAllocFinalPriceEdited(false);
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
                                        className="text-[11px] font-medium text-indigo-700 hover:underline"
                                      >
                                        Reset to calculated
                                      </button>
                                    )}
                                  </div>
                                  {allocPreview.finalPricePaise !==
                                    allocPreview.calculatedPricePaise && (
                                    <div className="mt-2.5">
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
                                </div>
                                <div>
                                  <span className="text-slate-500">
                                    Residency Start Date
                                  </span>
                                  <p className="font-medium text-slate-900">
                                    {allocPreview.startDate}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-slate-500">
                                    Remaining Days in Billing Period
                                  </span>
                                  <p className="font-medium text-slate-900">
                                    {allocPreview.stayDays} of{' '}
                                    {allocPreview.totalPeriodDays} days (
                                    {allocPreview.periodLabel})
                                  </p>
                                </div>
                                <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-medium text-emerald-950">
                                      First Invoice Amount
                                    </span>
                                    <span className="text-sm font-bold text-emerald-700">
                                      {formatPaise(
                                        allocPreview.firstInvoiceAmountPaise,
                                        allocPreview.currency
                                      )}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-[11px] text-emerald-900">
                                    {allocPreview.isProRata
                                      ? `Prorated for ${allocPreview.stayDays} remaining day${allocPreview.stayDays === 1 ? '' : 's'} out of ${allocPreview.totalPeriodDays} days in ${allocPreview.periodLabel} (${allocPreview.periodStart} to ${allocPreview.periodEnd}) from the final agreed price of ${formatPaise(allocPreview.finalPricePaise, allocPreview.currency)}${billingCycleSuffix(allocPreview.billingCycle)}.`
                                      : `Full-period charge (${allocPreview.stayDays} of ${allocPreview.totalPeriodDays} days in ${allocPreview.periodLabel}) based on the final agreed price of ${formatPaise(allocPreview.finalPricePaise, allocPreview.currency)}${billingCycleSuffix(allocPreview.billingCycle)}.`}
                                  </p>
                                </div>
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
                                  ), issue first fee invoice (
                                  {formatPaise(
                                    allocPreview.firstInvoiceAmountPaise,
                                    allocPreview.currency
                                  )}
                                  ), and send single-use Student Portal invitation email now.
                                </span>
                              </label>

                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  !confirmExplicit ||
                                  !allocOptions?.hasAnyEligibleBed ||
                                  (allocPreview.finalPricePaise !==
                                    allocPreview.calculatedPricePaise &&
                                    !allocPriceAdjustReason.trim())
                                }
                                onClick={() =>
                                  void runAction(async () => {
                                    const res =
                                      await admissionsApi.confirmAdmissionAndAllocateBed(
                                        detail.application.id,
                                        {
                                          buildingId: allocBuildingId,
                                          floorLabel: allocFloorLabel || null,
                                          roomId: allocRoomId,
                                          bedIds: allocBedIds,
                                          billingCycle: allocBillingCycle,
                                          startDate: allocStartDate,
                                          dueDate: allocDueDate,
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
                                          confirmExplicit: true,
                                          idempotencyKey: `ui-confirm:${detail.application.id}`,
                                          notes: approveNotes || undefined,
                                        }
                                      );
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
                                  }, 'Confirmed Admission, Allocated Bed, Generated First Invoice & Triggered Invitation!')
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

                      {/* Student Login Credentials Card */}
                      {detail.linkedStudent && (
                        <div className="space-y-3 rounded-xl border border-emerald-200 bg-white p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <KeyRound className="h-4 w-4 text-emerald-700" />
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
                          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Student Login
                            </span>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <span className="break-all font-mono text-xs text-slate-800">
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
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <Copy className="h-3 w-3" />
                                  Copy Login Link
                                </button>
                                <a
                                  href={studentLoginPath}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  Open Login Page
                                </a>
                              </div>
                            </div>
                          </div>

                          {/* 2. Student Account */}
                          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Student Account
                            </span>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="block text-[11px] text-slate-500">
                                  Username (Student Code)
                                </span>
                                <span className="font-mono text-xs font-bold text-slate-900">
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
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Copy className="h-3 w-3" />
                                Copy Username
                              </button>
                            </div>
                          </div>

                          {/* 3. Temporary Password / Student Password Management */}
                          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                  Student Password Management
                                </span>
                                <p className="text-[11px] text-slate-600">
                                  Assign a temporary password. Student must
                                  set their own permanent password on first
                                  login.
                                </p>
                              </div>
                            </div>

                            {oneTimeCredentials?.applicationId ===
                              detail.application.id && (
                              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-[11px] font-bold text-amber-950">
                                      One-Time Temporary Password (Shown Once)
                                    </p>
                                    <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                                      {oneTimeCredentials.temporaryPassword}
                                    </p>
                                    <p className="mt-1 text-[11px] text-amber-900">
                                      Share this securely with the student. It
                                      cannot be retrieved again once dismissed.
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard.writeText(
                                          oneTimeCredentials.temporaryPassword
                                        );
                                        onSuccess?.(
                                          'Temporary password copied.'
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                                    >
                                      <Copy className="h-3 w-3" />
                                      Copy Password
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOneTimeCredentials(null)
                                      }
                                      className="text-[11px] font-medium text-amber-900 underline"
                                    >
                                      Dismiss
                                    </button>
                                  </div>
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
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    Generate Temporary Password
                                  </button>
                                </div>

                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                  <div className="relative flex-1">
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
                                      className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-3 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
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
                                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <KeyRound className="h-3.5 w-3.5" />
                                    Assign/Reset Password
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500">
                                Password management is only available for active
                                residents with a current bed allocation.
                              </p>
                            )}
                          </div>

                          {/* 4. Invitation */}
                          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                Invitation
                              </span>
                              <span className="text-xs font-medium text-slate-800">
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
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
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
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Version &amp; Audit Timeline ({detail.history.length})
                    </h4>
                    <div className="mt-2 space-y-2">
                      {detail.history.map((h) => (
                        <div
                          key={h.id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">
                              v{h.versionNumber} · {h.eventType} ({h.actorType})
                            </span>
                            <span className="text-slate-500">
                              {new Date(h.createdAt).toLocaleString()}
                            </span>
                          </div>
                          {h.notes && (
                            <p className="mt-1 text-slate-700">{h.notes}</p>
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
                  </div>
                </div>
              )}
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
