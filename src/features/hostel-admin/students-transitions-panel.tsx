import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  BedDouble,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Eye,
  LogOut,
  Search,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DashboardStatCard } from './components/dashboard-cards';
import {
  formatPaise,
  rupeesInputToPaise,
  type AllocationEventType,
  type BedDto,
  type BillingCycle,
  type FeeAssignmentDto,
  type FeeOverrideDto,
  type FeePlanDto,
  type HostelBillingApiClient,
  type InvoiceDto,
  type ProRataCalculationDto,
  type RoomDto,
  type StudentDto,
  type StudentManagementDashboardDto,
  type StudentManagementDetailDto,
  type StudentPaymentStatus,
} from '@/lib/hostel-billing-api';

interface StudentsTransitionsPanelProps {
  api: HostelBillingApiClient;
  students: StudentDto[];
  rooms: RoomDto[];
  beds: BedDto[];
  feePlans: FeePlanDto[];
  assignments: FeeAssignmentDto[];
  overrides: FeeOverrideDto[];
  invoices: InvoiceDto[];
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
  initialDashboard?: StudentManagementDashboardDto | null;
}

type DashboardTab = 'directory' | 'occupancy' | 'fees' | 'transitions';
type SortField = 'name' | 'outstanding' | 'dueDate' | 'admissionDate';

function localIsoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function paymentStatusBadgeClass(status: StudentPaymentStatus): string {
  switch (status) {
    case 'PAID':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'PARTIAL':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'OVERDUE':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

function residencyBadgeClass(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'CHECKED_OUT':
      return 'border-slate-200 bg-slate-100 text-slate-600';
    case 'SUSPENDED':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    default:
      return 'border-indigo-200 bg-indigo-50 text-indigo-800';
  }
}

function bedStatusChipClass(status: string): string {
  switch (status) {
    case 'VACANT':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'OCCUPIED':
      return 'border-indigo-200 bg-indigo-50 text-indigo-800';
    case 'RESERVED':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-600';
  }
}

export function StudentsTransitionsPanel({
  api,
  students,
  rooms,
  beds,
  feePlans,
  overrides,
  invoices,
  onChanged,
  onError,
  onSuccess,
  initialDashboard = null,
}: StudentsTransitionsPanelProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('directory');
  const [busy, setBusy] = useState(false);

  // Live Dashboard Read Model
  const [dashboard, setDashboard] =
    useState<StudentManagementDashboardDto | null>(initialDashboard);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);
  const dashSeqRef = useRef(0);

  // Student Details Drawer
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    null
  );
  const [studentDetail, setStudentDetail] =
    useState<StudentManagementDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailSeqRef = useRef(0);

  // Search, Filters, Sorting, Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBuildingId, setFilterBuildingId] = useState('');
  const [filterFloor, setFilterFloor] = useState('');
  const [filterRoomId, setFilterRoomId] = useState('');
  const [filterPaymentStatus, setFilterPaymentStatus] = useState('');
  const [filterResidency, setFilterResidency] = useState('');
  const [filterFeePlanId, setFilterFeePlanId] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Occupancy Expandable Building State
  const [expandedBuildings, setExpandedBuildings] = useState<
    Record<string, boolean>
  >({});

  // Preserved Existing Workflow Form States
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [checkInDate, setCheckInDate] = useState(() => localIsoToday());
  const [activateAccount, setActivateAccount] = useState(true);

  const [assignStudentId, setAssignStudentId] = useState('');
  const [assignPlanId, setAssignPlanId] = useState('');
  const [assignFrom, setAssignFrom] = useState(() => localIsoToday());

  const [ovStudentId, setOvStudentId] = useState('');
  const [ovAmountRs, setOvAmountRs] = useState('6500');
  const [ovReason, setOvReason] = useState('');
  const [ovFrom, setOvFrom] = useState(() => localIsoToday());
  const [ovTo, setOvTo] = useState('');

  const [trStudentId, setTrStudentId] = useState('');
  const [trEventType, setTrEventType] =
    useState<AllocationEventType>('ADMISSION');
  const [trDate, setTrDate] = useState(() => localIsoToday());
  const [trRoomId, setTrRoomId] = useState('');
  const [trBedId, setTrBedId] = useState('');
  const [trCycle, setTrCycle] = useState<BillingCycle>('MONTHLY');
  const [trNotes, setTrNotes] = useState('');
  const [proRataPreview, setProRataPreview] =
    useState<ProRataCalculationDto | null>(null);
  const [postToInvoiceId, setPostToInvoiceId] = useState('');

  const bedMap = useMemo(() => new Map(beds.map((b) => [b.id, b])), [beds]);
  const studentMap = useMemo(
    () => new Map(students.map((s) => [s.studentId, s])),
    [students]
  );

  const loadDashboard = useCallback(async () => {
    const seq = ++dashSeqRef.current;
    setDashLoading(true);
    setDashError(null);
    try {
      const data = await api.getStudentManagementDashboard();
      if (seq === dashSeqRef.current) {
        setDashboard(data);
      }
    } catch (err) {
      if (seq === dashSeqRef.current) {
        setDashError(
          err instanceof Error
            ? err.message
            : 'Unable to load student management dashboard.'
        );
      }
    } finally {
      if (seq === dashSeqRef.current) {
        setDashLoading(false);
      }
    }
  }, [api]);

  const loadStudentDetail = useCallback(
    async (studentId: string) => {
      const seq = ++detailSeqRef.current;
      setSelectedStudentId(studentId);
      setDetailLoading(true);
      setDetailError(null);
      try {
        const res = await api.getStudentManagementDetail(studentId);
        if (seq === detailSeqRef.current) {
          setStudentDetail(res);
        }
      } catch (err) {
        if (seq === detailSeqRef.current) {
          setStudentDetail(null);
          setDetailError(
            err instanceof Error
              ? err.message
              : 'Unable to load student details.'
          );
        }
      } finally {
        if (seq === detailSeqRef.current) {
          setDetailLoading(false);
        }
      }
    },
    [api]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function runAction(fn: () => Promise<void>, okMessage: string) {
    setBusy(true);
    try {
      await fn();
      await Promise.all([onChanged(), loadDashboard()]);
      if (selectedStudentId) {
        await loadStudentDetail(selectedStudentId);
      }
      onSuccess(okMessage);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  // Filter options derived from live dashboard data
  const filterFloorOptions = useMemo(() => {
    const rows = dashboard?.students ?? [];
    const filtered = filterBuildingId
      ? rows.filter((r) => r.buildingId === filterBuildingId)
      : rows;
    return Array.from(
      new Set(
        filtered.map((r) => r.floorLabel).filter((v): v is string => Boolean(v))
      )
    ).sort();
  }, [dashboard, filterBuildingId]);

  const filterRoomOptions = useMemo(() => {
    const allRooms = dashboard?.buildingOccupancy ?? [];
    const blds = filterBuildingId
      ? allRooms.filter((b) => b.buildingId === filterBuildingId)
      : allRooms;
    const flatRooms = blds.flatMap((b) =>
      b.rooms.map((rm) => ({
        id: rm.roomId,
        label: `${b.buildingName} · Room ${rm.roomNumber}`,
        floorLabel: rm.floorLabel,
      }))
    );
    return filterFloor
      ? flatRooms.filter((r) => r.floorLabel === filterFloor)
      : flatRooms;
  }, [dashboard, filterBuildingId, filterFloor]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (dashboard?.students ?? []).filter((row) => {
      if (q) {
        const matches =
          row.fullName.toLowerCase().includes(q) ||
          row.studentCode.toLowerCase().includes(q) ||
          (row.phone ?? '').toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (filterBuildingId && row.buildingId !== filterBuildingId) return false;
      if (filterFloor && row.floorLabel !== filterFloor) return false;
      if (filterRoomId && row.roomId !== filterRoomId) return false;
      if (filterPaymentStatus && row.paymentStatus !== filterPaymentStatus)
        return false;
      if (filterResidency && row.residencyStatus !== filterResidency)
        return false;
      if (filterFeePlanId) {
        if (filterFeePlanId === '__AGREED__') {
          if (row.feePlanId !== null) return false;
        } else if (row.feePlanId !== filterFeePlanId) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = a.fullName.localeCompare(b.fullName);
      } else if (sortBy === 'outstanding') {
        cmp = a.outstandingPaise - b.outstandingPaise;
      } else if (sortBy === 'dueDate') {
        cmp = (a.nextDueDate ?? '9999-12-31').localeCompare(
          b.nextDueDate ?? '9999-12-31'
        );
      } else if (sortBy === 'admissionDate') {
        cmp = (a.admissionDate ?? '').localeCompare(b.admissionDate ?? '');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [
    dashboard,
    searchQuery,
    filterBuildingId,
    filterFloor,
    filterRoomId,
    filterPaymentStatus,
    filterResidency,
    filterFeePlanId,
    sortBy,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = useMemo(
    () =>
      filteredStudents.slice(
        (safePage - 1) * pageSize,
        safePage * pageSize
      ),
    [filteredStudents, safePage]
  );

  // Preserved Existing Action Handlers
  const handleCreateStudent = (e: FormEvent) => {
    e.preventDefault();
    void runAction(
      async () => {
        await api.createStudent({
          fullName,
          email,
          phone: phone || undefined,
          studentCode,
          temporaryPassword: tempPassword,
          checkInDate,
          activateAccount,
        });
        setFullName('');
        setEmail('');
        setStudentCode('');
        setTempPassword('');
      },
      activateAccount
        ? 'Student resident onboarded with active account.'
        : 'Pending applicant created (no active account slot used).'
    );
  };

  const handleAssignPlan = (e: FormEvent) => {
    e.preventDefault();
    const sId = assignStudentId || students[0]?.studentId;
    const pId = assignPlanId || feePlans[0]?.id;
    if (!sId || !pId) {
      onError('Select both a student and a fee plan.');
      return;
    }
    void runAction(async () => {
      await api.assignStudentFeePlan({
        studentId: sId,
        feePlanId: pId,
        effectiveFrom: assignFrom,
      });
    }, 'Student assigned to fee plan.');
  };

  const handleCreateOverride = (e: FormEvent) => {
    e.preventDefault();
    const sId = ovStudentId || students[0]?.studentId;
    const adjustedAmountPaise = rupeesInputToPaise(ovAmountRs);
    if (!sId) {
      onError('Select a student for the fee override.');
      return;
    }
    if (adjustedAmountPaise <= 0) {
      onError('Override amount must be positive.');
      return;
    }
    void runAction(async () => {
      await api.createStudentOverride({
        studentId: sId,
        adjustedAmountPaise,
        reason: ovReason,
        effectiveFrom: ovFrom,
        effectiveTo: ovTo || null,
      });
      setOvReason('');
    }, 'Individual student fee override recorded (standard fee config preserved).');
  };

  const handleTransition = (e: FormEvent) => {
    e.preventDefault();
    const sId = trStudentId || students[0]?.studentId;
    if (!sId) {
      onError('Select a student.');
      return;
    }
    void runAction(async () => {
      const selectedBed = trBedId ? bedMap.get(trBedId) : undefined;
      const resolvedRoomId =
        trEventType === 'CHECKOUT'
          ? null
          : trRoomId || selectedBed?.roomId || null;
      const result = await api.recordAllocationTransition({
        studentId: sId,
        eventType: trEventType,
        effectiveDate: trDate,
        newRoomId: resolvedRoomId,
        newBedId: trEventType === 'CHECKOUT' ? null : trBedId || null,
        billingCycle: trCycle,
        notes: trNotes || undefined,
      });
      setProRataPreview(result.proRataPreview);
      setTrNotes('');
    }, 'Accommodation transition saved and pro-rata preview calculated.');
  };

  const handleConfirmProRata = () => {
    if (!proRataPreview) return;
    const studentInvoices = invoices.filter(
      (i) => i.studentId === proRataPreview.studentId
    );
    const feeRecordId = postToInvoiceId || studentInvoices[0]?.id || null;
    void runAction(async () => {
      await api.confirmProRata(proRataPreview.id, {
        feeRecordId,
      });
      setProRataPreview(null);
    }, 'Pro-rata adjustment confirmed and posted as a separate invoice line item.');
  };

  const summary = dashboard?.summary;

  return (
    <div className="space-y-5 min-w-0">
      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Students management sections"
        className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
      >
        {(
          [
            {
              id: 'directory',
              label: 'Overview & Directory',
              icon: Users,
              iconColor: 'text-blue-600',
              activeBg: 'border-blue-600 bg-blue-600 text-white shadow-sm',
            },
            {
              id: 'occupancy',
              label: 'Accommodation Occupancy',
              icon: Building2,
              iconColor: 'text-purple-600',
              activeBg: 'border-purple-600 bg-purple-600 text-white shadow-sm',
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center justify-center sm:justify-start gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                active
                  ? tab.activeBg
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-white' : tab.iconColor}`}
                aria-hidden="true"
              />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {dashError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <span>{dashError}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadDashboard()}
          >
            Retry
          </Button>
        </div>
      )}

      {/* TAB 1: OVERVIEW & DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="space-y-5">
          {/* 7 Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-4">
            <DashboardStatCard
              title="Total Students"
              value={summary ? summary.totalStudents : '—'}
              helperText="All registered"
              icon={Users}
              tone="blue"
            />
            <DashboardStatCard
              title="Active Residents"
              value={summary ? summary.activeResidents : '—'}
              helperText="Currently residing"
              icon={CheckCircle2}
              tone="emerald"
            />
            <DashboardStatCard
              title="Checked-Out"
              value={summary ? summary.checkedOutStudents : '—'}
              helperText="Completed stay"
              icon={LogOut}
              tone="amber"
            />
            <DashboardStatCard
              title="Occupied Beds"
              value={summary ? summary.totalOccupiedBeds : '—'}
              helperText="Assigned beds"
              icon={BedDouble}
              tone="purple"
            />
            <DashboardStatCard
              title="Vacant Beds"
              value={summary ? summary.totalVacantBeds : '—'}
              helperText="Available beds"
              icon={DoorOpen}
              tone="cyan"
            />
            <DashboardStatCard
              title="Payments Received"
              value={summary ? formatPaise(summary.paymentsReceivedPaise) : '—'}
              helperText="Captured total"
              icon={Wallet}
              tone="emerald"
              valueClassName="whitespace-nowrap"
            />
            <div className="col-span-2 sm:col-span-1">
              <DashboardStatCard
                title="Outstanding"
                value={
                  summary ? formatPaise(summary.outstandingAmountPaise) : '—'
                }
                helperText="Pending dues"
                icon={AlertCircle}
                tone="rose"
                valueClassName="whitespace-nowrap"
              />
            </div>
          </div>

          {/* Search, Filter & Sort Controls */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, student code, mobile, or email..."
                  className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs sm:text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <select
                value={filterBuildingId}
                onChange={(e) => {
                  setFilterBuildingId(e.target.value);
                  setFilterFloor('');
                  setFilterRoomId('');
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Buildings</option>
                {(dashboard?.buildingOccupancy ?? []).map((b) => (
                  <option key={b.buildingId} value={b.buildingId}>
                    {b.buildingName}
                  </option>
                ))}
              </select>

              <select
                value={filterFloor}
                onChange={(e) => {
                  setFilterFloor(e.target.value);
                  setFilterRoomId('');
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Floors</option>
                {filterFloorOptions.map((fl) => (
                  <option key={fl} value={fl}>
                    {fl}
                  </option>
                ))}
              </select>

              <select
                value={filterRoomId}
                onChange={(e) => {
                  setFilterRoomId(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Rooms</option>
                {filterRoomOptions.map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.label}
                  </option>
                ))}
              </select>

              <select
                value={filterPaymentStatus}
                onChange={(e) => {
                  setFilterPaymentStatus(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Payment Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="PENDING">Pending</option>
                <option value="OVERDUE">Overdue</option>
              </select>

              <select
                value={filterResidency}
                onChange={(e) => {
                  setFilterResidency(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Residency Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="CHECKED_OUT">Checked Out</option>
                <option value="APPLICANT">Applicant</option>
                <option value="SUSPENDED">Suspended</option>
              </select>

              <select
                value={filterFeePlanId}
                onChange={(e) => {
                  setFilterFeePlanId(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
              >
                <option value="">All Fee Plans</option>
                <option value="__AGREED__">Agreed Room/Bed Rate</option>
                {feePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="text-slate-600">
                Showing <strong>{filteredStudents.length}</strong> of{' '}
                <strong>{dashboard?.students.length ?? 0}</strong> students
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="font-medium text-slate-500">Sort by:</label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortField)}
                  className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="name">Name</option>
                  <option value="outstanding">Outstanding Balance</option>
                  <option value="dueDate">Next Due Date</option>
                  <option value="admissionDate">Admission Date</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                  }
                  className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {sortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
                </button>
              </div>
            </div>

            {/* Directory Table / Mobile Cards */}
            {dashLoading && !dashboard ? (
              <p className="py-8 text-center text-xs sm:text-sm text-slate-500">
                Loading live student directory...
              </p>
            ) : paginatedStudents.length === 0 ? (
              <p className="py-8 text-center text-xs sm:text-sm text-slate-500">
                No students match the selected filters.
              </p>
            ) : (
              <>
                {/* Desktop Table — 8 clean columns visible without horizontal scroll */}
                <div className="hidden lg:block rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full table-fixed text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="w-[15%] py-3 px-2.5 xl:px-3">Student</th>
                        <th className="w-[19%] py-3 px-2.5 xl:px-3">Contact</th>
                        <th className="w-[14%] py-3 px-2.5 xl:px-3">Building / Floor</th>
                        <th className="w-[15%] py-3 px-2.5 xl:px-3">Room / Bed(s)</th>
                        <th className="w-[10%] py-3 px-2.5 xl:px-3">Monthly Fee</th>
                        <th className="w-[10%] py-3 px-2.5 xl:px-3">Outstanding</th>
                        <th className="w-[9%] py-3 px-2.5 xl:px-3">Residency</th>
                        <th className="w-[8%] py-3 px-2.5 xl:px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {paginatedStudents.map((row) => (
                        <tr
                          key={row.studentId}
                          onClick={() => void loadStudentDetail(row.studentId)}
                          className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                        >
                          <td className="py-3 px-2.5 xl:px-3 break-words align-top">
                            <p className="font-bold text-slate-900">
                              {row.fullName}
                            </p>
                            <p className="text-[11px] font-medium text-slate-500">
                              {row.studentCode}
                            </p>
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 break-words align-top">
                            <p className="text-slate-800">{row.phone || '—'}</p>
                            <p className="text-[11px] text-slate-500 break-all">
                              {row.email}
                            </p>
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 break-words align-top">
                            <p className="font-medium text-slate-800">
                              {row.buildingName || 'Unassigned'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {row.floorLabel || '—'}
                            </p>
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 break-words align-top">
                            <p className="font-semibold text-slate-900">
                              {row.roomNumber
                                ? `Rm ${row.roomNumber} (${row.roomType})`
                                : 'Unassigned'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {row.bedCodes.length > 0
                                ? row.bedCodes.join(', ')
                                : 'No beds'}
                            </p>
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 font-semibold text-slate-900 tabular-nums whitespace-nowrap align-top">
                            {row.effectiveMonthlyFeePaise > 0
                              ? formatPaise(row.effectiveMonthlyFeePaise)
                              : '—'}
                            {row.hasActiveOverride && (
                              <span className="block text-[10px] font-medium text-indigo-700">
                                Override
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 font-bold text-rose-700 tabular-nums whitespace-nowrap align-top">
                            {formatPaise(row.outstandingPaise)}
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 whitespace-nowrap align-top">
                            <Badge
                              className={`${residencyBadgeClass(
                                row.residencyStatus
                              )} px-2 py-0.5 text-[11px]`}
                            >
                              {row.residencyStatus}
                            </Badge>
                          </td>
                          <td className="py-3 px-2.5 xl:px-3 text-right whitespace-nowrap align-top">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 rounded-lg border-blue-200 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                              onClick={(e) => {
                                e.stopPropagation();
                                void loadStudentDetail(row.studentId);
                              }}
                            >
                              <Eye className="mr-1 h-3.5 w-3.5" /> View
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Table */}
                <div className="lg:hidden rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full table-fixed text-left text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="w-[27%] py-2 px-1.5">Student</th>
                        <th className="w-[21%] py-2 px-1.5">Room</th>
                        <th className="w-[20%] py-2 px-1.5">Outstanding</th>
                        <th className="w-[17%] py-2 px-1.5">Status</th>
                        <th className="w-[15%] py-2 px-1.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {paginatedStudents.map((row) => (
                        <tr
                          key={row.studentId}
                          onClick={() => void loadStudentDetail(row.studentId)}
                          className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                        >
                          <td className="py-2.5 px-1.5 align-top">
                            <p className="font-bold text-slate-900 truncate">
                              {row.fullName}
                            </p>
                            <p className="text-[10px] font-medium text-slate-500 truncate">
                              {row.studentCode}
                            </p>
                          </td>
                          <td className="py-2.5 px-1.5 align-top">
                            <p className="font-medium text-slate-800 truncate">
                              {row.buildingName || 'Unassigned'}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {row.roomNumber
                                ? `Rm ${row.roomNumber}`
                                : 'No room'}
                            </p>
                          </td>
                          <td className="py-2.5 px-1.5 font-bold text-rose-700 tabular-nums whitespace-nowrap align-top">
                            {formatPaise(row.outstandingPaise)}
                          </td>
                          <td className="py-2.5 px-1.5 whitespace-nowrap align-top">
                            <Badge
                              className={`${residencyBadgeClass(
                                row.residencyStatus
                              )} px-1.5 py-0.5 text-[9px]`}
                            >
                              {row.residencyStatus}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-1.5 text-right whitespace-nowrap align-top">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-lg border-blue-200 px-2 text-[10px] font-semibold text-blue-700 hover:bg-blue-50"
                              onClick={(e) => {
                                e.stopPropagation();
                                void loadStudentDetail(row.studentId);
                              }}
                            >
                              <Eye className="mr-0.5 h-3 w-3" /> View
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="font-medium text-slate-600">
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="min-h-[36px] rounded-xl"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safePage >= totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      className="min-h-[36px] rounded-xl"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: ACCOMMODATION OCCUPANCY */}
      {activeTab === 'occupancy' && (
        <div className="space-y-4">
          {(dashboard?.buildingOccupancy ?? []).length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No active buildings found in Accommodations &amp; Pricing.
            </div>
          ) : (
            (dashboard?.buildingOccupancy ?? []).map((bld) => {
              const isExpanded = expandedBuildings[bld.buildingId] ?? true;
              return (
                <section
                  key={bld.buildingId}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedBuildings((prev) => ({
                        ...prev,
                        [bld.buildingId]: !isExpanded,
                      }))
                    }
                    className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {bld.buildingName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          ({bld.buildingCode})
                        </span>
                      </h2>
                      <p className="text-xs text-slate-600">
                        {bld.totalRooms} rooms · {bld.totalBeds} beds ·{' '}
                        <strong className="text-indigo-700">
                          {bld.occupiedBeds} occupied
                        </strong>{' '}
                        ·{' '}
                        <strong className="text-emerald-700">
                          {bld.vacantBeds} vacant
                        </strong>{' '}
                        · {bld.reservedBeds} reserved
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge className="border-indigo-200 bg-indigo-50 text-indigo-800">
                        {bld.occupancyPercent}% Occupied
                      </Badge>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-500 transition ${isExpanded ? 'rotate-180' : ''}`}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="grid grid-cols-1 gap-3 pt-2 md:grid-cols-2">
                      {bld.rooms.map((rm) => (
                        <div
                          key={rm.roomId}
                          className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">
                              Room {rm.roomNumber} · {rm.floorLabel} (
                              {rm.roomType})
                            </span>
                            <span className="text-[11px] text-slate-600">
                              {rm.occupiedBeds}/{rm.beds.length} occupied
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {rm.beds.map((bed) => (
                              <button
                                key={bed.id}
                                type="button"
                                disabled={!bed.assignedStudentId}
                                onClick={() => {
                                  if (bed.assignedStudentId) {
                                    void loadStudentDetail(
                                      bed.assignedStudentId
                                    );
                                  }
                                }}
                                className={`rounded-md border px-2 py-1 text-[11px] font-medium ${bedStatusChipClass(bed.status)} ${
                                  bed.assignedStudentId
                                    ? 'cursor-pointer hover:underline'
                                    : 'cursor-default'
                                }`}
                              >
                                {bed.bedCode}: {bed.status}
                                {bed.assignedStudentName
                                  ? ` (${bed.assignedStudentName})`
                                  : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: FEE MANAGEMENT (PRESERVED WORKFLOWS) */}
      {activeTab === 'fees' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-emerald-700" />
              Onboard Student
            </h2>
            <form onSubmit={handleCreateStudent} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  placeholder="Full Name *"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
                <input
                  placeholder="Student Code *"
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  placeholder="Email *"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
                <input
                  placeholder="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="password"
                  placeholder="Temporary Password *"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
                <input
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={activateAccount}
                  onChange={(e) => setActivateAccount(e.target.checked)}
                />
                Activate student login account immediately
              </label>
              <Button type="submit" size="sm" disabled={busy}>
                Onboard Student
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Assign Standard Fee Plan
            </h2>
            <form onSubmit={handleAssignPlan} className="space-y-3">
              <select
                value={assignStudentId || students[0]?.studentId || ''}
                onChange={(e) => setAssignStudentId(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                {students.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.fullName} ({s.studentCode})
                  </option>
                ))}
              </select>
              <select
                value={assignPlanId || feePlans[0]?.id || ''}
                onChange={(e) => setAssignPlanId(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                {feePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.billingCycle} ·{' '}
                    {formatPaise(p.defaultAmountPaise)})
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={assignFrom}
                onChange={(e) => setAssignFrom(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={busy || students.length === 0 || feePlans.length === 0}
              >
                Assign Fee Plan
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Individual Student Fee Override
            </h2>
            <form onSubmit={handleCreateOverride} className="space-y-3">
              <select
                value={ovStudentId || students[0]?.studentId || ''}
                onChange={(e) => setOvStudentId(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                {students.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.fullName} ({s.studentCode})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.01"
                  value={ovAmountRs}
                  onChange={(e) => setOvAmountRs(e.target.value)}
                  placeholder="Custom Amount (₹)"
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
                <input
                  value={ovReason}
                  onChange={(e) => setOvReason(e.target.value)}
                  placeholder="Clear audit reason *"
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="date"
                  value={ovFrom}
                  onChange={(e) => setOvFrom(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  required
                />
                <input
                  type="date"
                  value={ovTo}
                  onChange={(e) => setOvTo(e.target.value)}
                  placeholder="Optional end date"
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={busy || students.length === 0}
              >
                Save Individual Override
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">
              Fee Override History ({overrides.length})
            </h2>
            <div className="mt-3 max-h-64 divide-y divide-slate-200 overflow-y-auto text-xs">
              {overrides.length === 0 ? (
                <p className="py-4 text-slate-500">
                  No individual student overrides recorded.
                </p>
              ) : (
                overrides.map((ov) => (
                  <div key={ov.id} className="space-y-1 py-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {studentMap.get(ov.studentId)?.fullName ?? ov.studentId}
                      </span>
                      <Badge
                        className={
                          ov.isActive
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }
                      >
                        {ov.isActive ? 'ACTIVE' : 'SUPERSEDED'}
                      </Badge>
                    </div>
                    <p className="text-slate-700">
                      Standard: {formatPaise(ov.originalStandardAmountPaise)} →
                      Adjusted:{' '}
                      <strong>{formatPaise(ov.adjustedAmountPaise)}</strong>
                    </p>
                    <p className="text-slate-500">
                      Reason: {ov.reason} · From {ov.effectiveFrom}
                      {ov.effectiveTo ? ` to ${ov.effectiveTo}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: TRANSITIONS & PRO-RATA (PRESERVED WORKFLOW) */}
      {activeTab === 'transitions' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
              Accommodation Transition &amp; Automatic Pro-Rata Preview
            </h2>
            <p className="text-xs text-slate-600">
              Supports ADMISSION, ROOM_CHANGE, BED_CHANGE, BUILDING_TRANSFER,
              and CHECKOUT with deterministic pro-rata previews.
            </p>
          </div>
          <form
            onSubmit={handleTransition}
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <div>
              <label className="text-xs font-medium text-slate-700">
                Student
              </label>
              <select
                value={trStudentId || students[0]?.studentId || ''}
                onChange={(e) => setTrStudentId(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                {students.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.fullName} ({s.studentCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">
                Transition Type
              </label>
              <select
                value={trEventType}
                onChange={(e) =>
                  setTrEventType(e.target.value as AllocationEventType)
                }
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="ADMISSION">ADMISSION</option>
                <option value="ROOM_CHANGE">ROOM_CHANGE</option>
                <option value="BED_CHANGE">BED_CHANGE</option>
                <option value="BUILDING_TRANSFER">BUILDING_TRANSFER</option>
                <option value="CHECKOUT">CHECKOUT</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-700">
                Effective Date
              </label>
              <input
                type="date"
                value={trDate}
                onChange={(e) => setTrDate(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                required
              />
            </div>

            {trEventType !== 'CHECKOUT' && (
              <>
                <div>
                  <label className="text-xs font-medium text-slate-700">
                    Target Room
                  </label>
                  <select
                    value={trRoomId}
                    onChange={(e) => {
                      setTrRoomId(e.target.value);
                      setTrBedId('');
                    }}
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                  >
                    <option value="">Any room</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        Room {r.roomNumber} ({r.roomType})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700">
                    Target Bed
                  </label>
                  <select
                    value={trBedId}
                    onChange={(e) => setTrBedId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
                    required
                  >
                    <option value="">Select vacant bed...</option>
                    {beds
                      .filter(
                        (b) =>
                          b.status !== 'OCCUPIED' &&
                          (!trRoomId || b.roomId === trRoomId)
                      )
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bedCode} ({b.status})
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="text-xs font-medium text-slate-700">
                Billing Cycle
              </label>
              <select
                value={trCycle}
                onChange={(e) => setTrCycle(e.target.value as BillingCycle)}
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="MONTHLY">MONTHLY</option>
                <option value="QUARTERLY">QUARTERLY</option>
                <option value="HALF_YEARLY">HALF_YEARLY</option>
                <option value="ANNUAL">ANNUAL</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-700">
                Notes
              </label>
              <input
                value={trNotes}
                onChange={(e) => setTrNotes(e.target.value)}
                placeholder="Reason for room transfer or checkout..."
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs"
              />
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                size="sm"
                disabled={busy || students.length === 0}
              >
                Record Transition &amp; Preview Pro-Rata
              </Button>
            </div>
          </form>

          {proRataPreview && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-indigo-950 flex items-center gap-1.5">
                  <Calculator className="h-4 w-4" />
                  Pro-Rata Preview ({proRataPreview.eventType})
                </span>
                <Badge className="border-indigo-300 bg-white text-indigo-800">
                  {proRataPreview.status}
                </Badge>
              </div>
              <p className="text-indigo-900">
                {proRataPreview.breakdownJson.previousAccommodationLabel ??
                  'Unassigned'}{' '}
                →{' '}
                {proRataPreview.breakdownJson.newAccommodationLabel ??
                  'Checked out'}{' '}
                ({proRataPreview.breakdownJson.dayCountConvention})
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-indigo-950">
                <div>
                  <span className="text-indigo-700">Previous Charge:</span>{' '}
                  <strong>
                    {formatPaise(proRataPreview.previousChargePaise)}
                  </strong>
                </div>
                <div>
                  <span className="text-indigo-700">New Charge:</span>{' '}
                  <strong>{formatPaise(proRataPreview.newChargePaise)}</strong>
                </div>
                <div>
                  <span className="text-indigo-700">Net Adjustment:</span>{' '}
                  <strong>
                    {proRataPreview.netAdjustmentPaise >= 0 ? '+' : ''}
                    {formatPaise(proRataPreview.netAdjustmentPaise)}
                  </strong>
                </div>
                <div>
                  <span className="text-indigo-700">Days:</span>{' '}
                  <strong>
                    {proRataPreview.newDaysCharged}/
                    {proRataPreview.daysInPeriod}
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={postToInvoiceId}
                  onChange={(e) => setPostToInvoiceId(e.target.value)}
                  className="h-8 rounded border border-indigo-200 bg-white px-2 text-xs"
                >
                  <option value="">Auto-match latest invoice (or credit)</option>
                  {invoices
                    .filter((i) => i.studentId === proRataPreview.studentId)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber || i.billingPeriodLabel} (Due:{' '}
                        {formatPaise(i.amountDuePaise)})
                      </option>
                    ))}
                </select>
                <Button
                  size="sm"
                  onClick={handleConfirmProRata}
                  disabled={busy}
                >
                  Confirm &amp; Post Pro-Rata Line Item
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STUDENT DETAILS DRAWER / MODAL */}
      {selectedStudentId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          onClick={() => setSelectedStudentId(null)}
        >
          <div
            className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {studentDetail?.student.fullName ?? 'Student Details'}
                </h2>
                <p className="text-xs text-slate-500">
                  {studentDetail?.student.studentCode ?? selectedStudentId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Loading student details...
              </p>
            ) : detailError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2">
                <p>{detailError}</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void loadStudentDetail(selectedStudentId)}
                >
                  Retry
                </Button>
              </div>
            ) : studentDetail ? (
              <div className="space-y-4 text-xs">
                {/* 1. Student Information */}
                <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-900">
                      Student Information
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <Badge
                        className={residencyBadgeClass(
                          studentDetail.student.residencyStatus
                        )}
                      >
                        {studentDetail.student.residencyStatus}
                      </Badge>
                      <Badge
                        className={
                          studentDetail.student.accountStatus === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }
                      >
                        Account: {studentDetail.student.accountStatus}
                      </Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-700">
                    <div>
                      <span className="text-slate-500">Name:</span>{' '}
                      {studentDetail.student.fullName}
                    </div>
                    <div>
                      <span className="text-slate-500">Student Code:</span>{' '}
                      {studentDetail.student.studentCode}
                    </div>
                    <div>
                      <span className="text-slate-500">Mobile:</span>{' '}
                      {studentDetail.student.phone || '—'}
                    </div>
                    <div>
                      <span className="text-slate-500">Email:</span>{' '}
                      {studentDetail.student.email}
                    </div>
                    <div>
                      <span className="text-slate-500">Admission Date:</span>{' '}
                      {studentDetail.student.checkInDate || '—'}
                    </div>
                    <div>
                      <span className="text-slate-500">Check-Out Date:</span>{' '}
                      {studentDetail.student.checkOutDate || '—'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {studentDetail.student.accountStatus === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .deactivateStudentAccount(
                                  studentDetail.student.studentId,
                                  'Admin manually disabled student account'
                                )
                                .then(() => undefined),
                            `Deactivated account for ${studentDetail.student.fullName}.`
                          )
                        }
                      >
                        Deactivate Account
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () =>
                              api
                                .activateStudentAccount(
                                  studentDetail.student.studentId
                                )
                                .then(() => undefined),
                            `Activated account for ${studentDetail.student.fullName}.`
                          )
                        }
                      >
                        Activate Account
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTrStudentId(studentDetail.student.studentId);
                        setSelectedStudentId(null);
                        setActiveTab('transitions');
                      }}
                    >
                      Process Transition / Checkout
                    </Button>
                  </div>
                </section>

                {/* 2. Accommodation */}
                <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <h3 className="font-semibold text-slate-900">
                    Accommodation
                  </h3>
                  {studentDetail.assignedBeds.length === 0 ? (
                    <p className="text-slate-500">
                      No beds currently assigned.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {studentDetail.assignedBeds.map((b) => (
                        <div
                          key={b.bedId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5"
                        >
                          <span className="font-medium text-slate-800">
                            {b.buildingName || '—'} · {b.floorLabel || '—'} ·
                            Room {b.roomNumber || '—'} ({b.roomType || '—'}) ·{' '}
                            <strong>Bed {b.bedCode}</strong>
                          </span>
                          <Badge className={bedStatusChipClass(b.status)}>
                            {b.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 3 & 4. Fee Information & Financial Summary */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <section className="rounded-xl border border-slate-200 p-3.5 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">
                      Fee Information
                    </h3>
                    <p>
                      <span className="text-slate-500">Plan:</span>{' '}
                      {studentDetail.feeInfo.feePlanName || 'Not assigned'}
                    </p>
                    <p>
                      <span className="text-slate-500">Pricing Basis:</span>{' '}
                      {studentDetail.feeInfo.pricingBasis || '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">Billing Cycle:</span>{' '}
                      {studentDetail.feeInfo.billingCycle || '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">
                        Effective Agreed Rate:
                      </span>{' '}
                      <strong>
                        {formatPaise(
                          studentDetail.feeInfo.effectiveAgreedRatePaise
                        )}
                      </strong>
                    </p>
                    {studentDetail.feeInfo.activeOverride && (
                      <p className="text-indigo-700">
                        Override active:{' '}
                        {studentDetail.feeInfo.activeOverride.reason}
                      </p>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate-200 p-3.5 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">
                      Financial Summary
                    </h3>
                    <p>
                      <span className="text-slate-500">Total Invoiced:</span>{' '}
                      {formatPaise(
                        studentDetail.financialSummary.totalInvoicedPaise
                      )}
                    </p>
                    <p>
                      <span className="text-slate-500">Total Paid:</span>{' '}
                      <span className="font-semibold text-emerald-700">
                        {formatPaise(
                          studentDetail.financialSummary.totalPaidPaise
                        )}
                      </span>
                    </p>
                    <p>
                      <span className="text-slate-500">Outstanding:</span>{' '}
                      <span className="font-semibold text-rose-700">
                        {formatPaise(
                          studentDetail.financialSummary.outstandingPaise
                        )}
                      </span>
                    </p>
                    <p>
                      <span className="text-slate-500">Next Due Date:</span>{' '}
                      {studentDetail.financialSummary.nextDueDate || '—'}
                    </p>
                  </section>
                </div>

                {/* 5. Invoice & Payment History */}
                <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <h3 className="font-semibold text-slate-900">
                    Invoice &amp; Payment History (
                    {studentDetail.invoices.length})
                  </h3>
                  {studentDetail.invoices.length === 0 ? (
                    <p className="text-slate-500">No invoices issued yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {studentDetail.invoices.map((inv) => (
                        <div key={inv.id} className="space-y-1 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {inv.invoiceNumber || inv.billingPeriodLabel} (
                              {inv.billingPeriodLabel})
                            </span>
                            <Badge
                              className={paymentStatusBadgeClass(
                                inv.status === 'PAID'
                                  ? 'PAID'
                                  : inv.status === 'PARTIAL'
                                    ? 'PARTIAL'
                                    : inv.status === 'OVERDUE'
                                      ? 'OVERDUE'
                                      : 'PENDING'
                              )}
                            >
                              {inv.status}
                            </Badge>
                          </div>
                          <p className="text-slate-700">
                            Amount: {formatPaise(inv.amountDuePaise)} · Paid:{' '}
                            {formatPaise(inv.amountPaidPaise)} · Remaining:{' '}
                            <strong>{formatPaise(inv.remainingPaise)}</strong> ·
                            Due: {inv.dueDate}
                          </p>
                          {inv.payments.length > 0 && (
                            <div className="pl-2 text-[11px] text-slate-600">
                              {inv.payments.map((p) => (
                                <p key={p.id}>
                                  Payment {formatPaise(p.amountPaise)} ·{' '}
                                  {p.paymentMethod} · {p.status} · Ref:{' '}
                                  {p.gatewayPaymentId || p.gatewayOrderId || p.id}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 6. Allocation & Audit History */}
                <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <h3 className="font-semibold text-slate-900">
                    Allocation &amp; Audit History (
                    {studentDetail.allocations.length})
                  </h3>
                  {studentDetail.allocations.length === 0 ? (
                    <p className="text-slate-500">
                      No allocation events recorded.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {studentDetail.allocations.map((al) => (
                        <div key={al.id} className="py-1.5">
                          <p className="font-medium text-slate-800">
                            {al.eventType} ·{' '}
                            {al.buildingName ? `${al.buildingName} · ` : ''}
                            {al.roomNumber ? `Room ${al.roomNumber} · ` : ''}
                            {al.bedCode ? `Bed ${al.bedCode}` : 'All beds released'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            From {al.effectiveFrom}
                            {al.effectiveTo ? ` to ${al.effectiveTo}` : ''}
                            {al.notes ? ` · ${al.notes}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  {studentDetail.auditLogs.length > 0 && (
                    <div className="border-t border-slate-100 pt-2">
                      <p className="font-medium text-slate-700">
                        Financial &amp; Residency Audit Logs (
                        {studentDetail.auditLogs.length})
                      </p>
                      <div className="mt-1 max-h-36 space-y-1 overflow-y-auto text-[11px] text-slate-600">
                        {studentDetail.auditLogs.map((log) => (
                          <p key={log.id}>
                            <strong>{log.action}</strong> ({log.entityType}) ·{' '}
                            {log.reason || 'Recorded'} ·{' '}
                            {new Date(log.createdAt).toLocaleString()}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
