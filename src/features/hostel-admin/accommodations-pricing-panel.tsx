import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BedDouble,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  DoorOpen,
  Edit3,
  History,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  BillingApiError,
  formatPaise,
  rupeesInputToPaise,
  type AccommodationSummaryDto,
  type BedDto,
  type BillingCycle,
  type BuildingDto,
  type BulkPricingPreviewItemDto,
  type FeePlanDto,
  type PricingBasis,
  type PricingRuleDto,
  type PricingScope,
  type RoomDto,
  type StudentDto,
} from '../../lib/hostel-billing-api';
import type { BedReservationDto } from '../../lib/admissions-api';
import type { TenantSubscriptionOverviewDto } from '../../lib/subscription-api';
import { DashboardStatCard } from './components/dashboard-cards';

interface AccommodationsPricingPanelProps {
  readonly api: ReturnType<
    typeof import('../../lib/hostel-billing-api').createHostelBillingApi
  >;
  readonly buildings: BuildingDto[];
  readonly rooms: RoomDto[];
  readonly beds: BedDto[];
  readonly accommodationSummary?: AccommodationSummaryDto | null;
  readonly feePlans: FeePlanDto[];
  readonly pricingRules: PricingRuleDto[];
  readonly students?: StudentDto[];
  readonly reservations?: BedReservationDto[];
  readonly subscriptionData?: TenantSubscriptionOverviewDto | null;
  readonly onNavigateModule?: (moduleId: string) => void;
  readonly onChanged: () => Promise<void>;
  readonly onError?: (msg: string) => void;
  readonly onSuccess?: (msg: string) => void;
}

const CYCLES: BillingCycle[] = [
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'ANNUAL',
];

const SCOPES: PricingScope[] = [
  'HOSTEL_DEFAULT',
  'BUILDING',
  'ROOM_TYPE',
  'ROOM',
  'BED',
];

const ROOM_TYPES = [
  'SINGLE',
  'DOUBLE',
  'TRIPLE',
  'QUAD',
  'DORMITORY',
  'SHARED',
];

const OCCUPANCY_POLICIES = [
  { value: 'SINGLE_GENDER', label: 'Single-Gender Room' },
  { value: 'CO_LIVING', label: 'Co-Living / Shared Mixed Policy' },
];

type CyclePriceMap = Record<BillingCycle, string>;

function emptyCycleMap(): CyclePriceMap {
  return {
    MONTHLY: '',
    QUARTERLY: '',
    HALF_YEARLY: '',
    ANNUAL: '',
  };
}

function getFloorOptionsForBuilding(building: BuildingDto | undefined): string[] {
  const count = Math.max(1, building?.totalFloors ?? 1);
  return Array.from({ length: count }, (_, idx) => `Floor ${idx + 1}`);
}

function parseFloorOrder(label: string | null | undefined): number {
  const match = /^floor\s+(\d+)$/i.exec(label?.trim() ?? '');
  return match ? Number.parseInt(match[1]!, 10) : Number.MAX_SAFE_INTEGER;
}

function resolveRuleForLocation(
  rules: PricingRuleDto[],
  params: {
    billingCycle: BillingCycle;
    onDate: string;
    buildingId?: string | null;
    roomType?: string | null;
    roomId?: string | null;
    bedId?: string | null;
    pricingBasis?: PricingBasis;
  }
): {
  bedRule: PricingRuleDto | null;
  roomRule: PricingRuleDto | null;
  roomTypeRule: PricingRuleDto | null;
  buildingRule: PricingRuleDto | null;
  hostelRule: PricingRuleDto | null;
  resolved: PricingRuleDto | null;
} {
  const basis = params.pricingBasis ?? 'PER_BED';
  const active = rules.filter(
    (r) =>
      r.isActive &&
      r.billingCycle === params.billingCycle &&
      r.effectiveFrom <= params.onDate &&
      (!r.effectiveTo || r.effectiveTo >= params.onDate)
  );
  const latest = (arr: PricingRuleDto[]) =>
    [...arr].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ??
    null;

  const bedRule =
    basis === 'PER_BED' && params.bedId
      ? latest(active.filter((r) => r.scope === 'BED' && r.bedId === params.bedId))
      : null;
  const roomRule = params.roomId
    ? latest(active.filter((r) => r.scope === 'ROOM' && r.roomId === params.roomId))
    : null;
  const roomTypeRule = params.roomType
    ? latest(
        active.filter(
          (r) =>
            r.scope === 'ROOM_TYPE' &&
            r.roomType === params.roomType!.toUpperCase() &&
            (!r.buildingId || r.buildingId === params.buildingId)
        )
      )
    : null;
  const buildingRule = params.buildingId
    ? latest(
        active.filter(
          (r) => r.scope === 'BUILDING' && r.buildingId === params.buildingId
        )
      )
    : null;
  const hostelRule = latest(
    active.filter((r) => r.scope === 'HOSTEL_DEFAULT')
  );
  const resolved =
    bedRule ?? roomRule ?? roomTypeRule ?? buildingRule ?? hostelRule ?? null;

  return {
    bedRule,
    roomRule,
    roomTypeRule,
    buildingRule,
    hostelRule,
    resolved,
  };
}

export function AccommodationsPricingPanel({
  api: billingApi,
  buildings,
  rooms,
  beds,
  accommodationSummary,
  feePlans,
  pricingRules,
  students = [],
  reservations = [],
  subscriptionData = null,
  onNavigateModule,
  onChanged: onRefresh,
  onError,
  onSuccess,
}: AccommodationsPricingPanelProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [pricingExpanded, setPricingExpanded] = useState(false);
  const [activeForm, setActiveForm] = useState<
    'building' | 'room' | 'bed' | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filters & Hierarchy Expansion
  const [buildingFilter, setBuildingFilter] = useState<string>('ALL');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [collapsedBuildings, setCollapsedBuildings] = useState<
    Record<string, boolean>
  >({});

  // Building Create / Edit State
  const [editingBuildingId, setEditingBuildingId] = useState<string | null>(null);
  const [bldCode, setBldCode] = useState('');
  const [bldName, setBldName] = useState('');
  const [bldDesc, setBldDesc] = useState('');
  const [bldFloors, setBldFloors] = useState('3');
  const [bldAddressNotes, setBldAddressNotes] = useState('');
  const [bldActive, setBldActive] = useState(true);

  // Room Create / Edit State
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [rmBuildingId, setRmBuildingId] = useState('');
  const [rmNumber, setRmNumber] = useState('');
  const [rmFloor, setRmFloor] = useState('');
  const [rmType, setRmType] = useState('DOUBLE');
  const [rmPricingBasis, setRmPricingBasis] = useState<PricingBasis>('PER_BED');
  const [rmPolicy, setRmPolicy] = useState('SINGLE_GENDER');
  const [rmGender, setRmGender] = useState('ANY');
  const [rmCapacity, setRmCapacity] = useState('2');
  const [rmInitialBeds, setRmInitialBeds] = useState('2');
  const [rmStatus, setRmStatus] = useState<
    'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE'
  >('AVAILABLE');
  const [rmNotes, setRmNotes] = useState('');

  // Room Pricing Configuration State (Create & Edit)
  const [rmPriceEffDate, setRmPriceEffDate] = useState(todayIso);
  const [rmCyclePrices, setRmCyclePrices] = useState<CyclePriceMap>(emptyCycleMap);
  const [rmBedPrices, setRmBedPrices] = useState<Record<number, CyclePriceMap>>(
    {}
  );
  const [editRmCycle, setEditRmCycle] = useState<BillingCycle>('MONTHLY');
  const [editRmOverrideRs, setEditRmOverrideRs] = useState('');
  const [editRmEffDate, setEditRmEffDate] = useState(todayIso);
  const [editRmNotes, setEditRmNotes] = useState('');

  // Bed Create / Edit State
  const [editingBedId, setEditingBedId] = useState<string | null>(null);
  const [bedBuildingId, setBedBuildingId] = useState('');
  const [bedFloor, setBedFloor] = useState('');
  const [bedRoomId, setBedRoomId] = useState('');
  const [bedCode, setBedCode] = useState('');
  const [bedStatus, setBedStatus] = useState<
    'VACANT' | 'RESERVED' | 'MAINTENANCE'
  >('VACANT');
  const [bedNotes, setBedNotes] = useState('');
  const [bedCreateEffDate, setBedCreateEffDate] = useState(todayIso);
  const [bedCreateCyclePrices, setBedCreateCyclePrices] =
    useState<CyclePriceMap>(emptyCycleMap);
  const [editBedCycle, setEditBedCycle] = useState<BillingCycle>('MONTHLY');
  const [editBedOverrideRs, setEditBedOverrideRs] = useState('');
  const [editBedEffDate, setEditBedEffDate] = useState(todayIso);
  const [editBedPriceNotes, setEditBedPriceNotes] = useState('');

  // Safe Delete Confirmation Dialog State
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'BUILDING' | 'ROOM' | 'BED';
    id: string;
    label: string;
    detail?: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);

  const openDeleteConfirm = (target: {
    kind: 'BUILDING' | 'ROOM' | 'BED';
    id: string;
    label: string;
    detail?: string;
  }) => {
    setDeleteModalError(null);
    setDeleteTarget(target);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteModalError(null);
    try {
      if (deleteTarget.kind === 'BUILDING') {
        await billingApi.deleteBuilding(deleteTarget.id);
        if (editingBuildingId === deleteTarget.id) {
          resetBuildingForm();
          setActiveForm(null);
        }
      } else if (deleteTarget.kind === 'ROOM') {
        await billingApi.deleteRoom(deleteTarget.id);
        if (editingRoomId === deleteTarget.id) {
          resetRoomForm();
          setActiveForm(null);
        }
      } else {
        await billingApi.deleteBed(deleteTarget.id);
        if (editingBedId === deleteTarget.id) {
          resetBedForm();
          setActiveForm(null);
        }
      }
      const deletedLabel = `${deleteTarget.kind === 'BUILDING' ? 'Building' : deleteTarget.kind === 'ROOM' ? 'Room' : 'Bed'} "${deleteTarget.label}" deleted successfully.`;
      setDeleteTarget(null);
      await onRefresh?.();
      onSuccess?.(deletedLabel);
    } catch (err) {
      const msg =
        err instanceof BillingApiError || err instanceof Error
          ? err.message
          : 'Deletion could not be completed.';
      setDeleteModalError(msg);
      onError?.(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  // Fee Plan Form
  const [planName, setPlanName] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [planCycle, setPlanCycle] = useState<BillingCycle>('MONTHLY');
  const [planAmountRs, setPlanAmountRs] = useState('8000');
  const [planLateFeeRs, setPlanLateFeeRs] = useState('250');
  const [planGraceDays, setPlanGraceDays] = useState('5');

  // Pricing Rule Form
  const [ruleFeePlanId, setRuleFeePlanId] = useState('');
  const [ruleScope, setRuleScope] = useState<PricingScope>('ROOM_TYPE');
  const [ruleBuildingId, setRuleBuildingId] = useState('');
  const [ruleRoomType, setRuleRoomType] = useState('DOUBLE');
  const [ruleRoomId, setRuleRoomId] = useState('');
  const [ruleBedId, setRuleBedId] = useState('');
  const [ruleCycle, setRuleCycle] = useState<BillingCycle>('MONTHLY');
  const [ruleAmountRs, setRuleAmountRs] = useState('9000');
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = useState(todayIso);
  const [ruleEffectiveTo, setRuleEffectiveTo] = useState('');
  const [ruleAutoClosePrev, setRuleAutoClosePrev] = useState(true);
  const [ruleNotes, setRuleNotes] = useState('');

  // Bulk Pricing State
  const [bulkScope, setBulkScope] = useState<
    'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED'
  >('ROOM_TYPE');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkCycle, setBulkCycle] = useState<BillingCycle>('MONTHLY');
  const [bulkMode, setBulkMode] = useState<'INCREASE' | 'DECREASE' | 'SET'>(
    'INCREASE'
  );
  const [bulkAmountRs, setBulkAmountRs] = useState('500');
  const [bulkEffectiveFrom, setBulkEffectiveFrom] = useState(todayIso);
  const [bulkPreviewItems, setBulkPreviewItems] = useState<
    BulkPricingPreviewItemDto[] | null
  >(null);
  const [bulkConfirmed, setBulkConfirmed] = useState(false);

  // Subscription / Building Capacity Derivation
  const activeSubscription = subscriptionData?.subscription ?? null;
  const planNameLabel = activeSubscription?.planName ?? 'No Active Plan';
  const maxBuildingsAllowed = activeSubscription?.maxBuildings ?? null;
  const usedBuildingsCount = buildings.length;
  const remainingBuildingCapacity =
    maxBuildingsAllowed !== null
      ? Math.max(0, maxBuildingsAllowed - usedBuildingsCount)
      : null;
  const isBuildingLimitReached =
    maxBuildingsAllowed === null || usedBuildingsCount >= maxBuildingsAllowed;
  const buildingUsagePct =
    maxBuildingsAllowed && maxBuildingsAllowed > 0
      ? Math.min(100, Math.round((usedBuildingsCount / maxBuildingsAllowed) * 100))
      : 100;

  const activeBuildings = useMemo(
    () => buildings.filter((b) => b.isActive),
    [buildings]
  );

  const buildingById = useMemo(
    () => new Map(buildings.map((b) => [b.id, b])),
    [buildings]
  );

  const roomById = useMemo(
    () => new Map(rooms.map((r) => [r.id, r])),
    [rooms]
  );

  const bedById = useMemo(() => new Map(beds.map((b) => [b.id, b])), [beds]);

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.studentId, s])),
    [students]
  );

  const activeReservationByBedId = useMemo(() => {
    const map = new Map<string, BedReservationDto>();
    const now = Date.now();
    for (const r of reservations) {
      if (r.status === 'ACTIVE' && new Date(r.expiresAt).getTime() > now) {
        map.set(r.bedId, r);
      }
    }
    return map;
  }, [reservations]);

  const bedsByRoomId = useMemo(() => {
    const map = new Map<string, BedDto[]>();
    for (const bed of beds) {
      const list = map.get(bed.roomId) ?? [];
      list.push(bed);
      map.set(bed.roomId, list);
    }
    return map;
  }, [beds]);

  const unassignedRooms = useMemo(
    () => rooms.filter((r) => !r.buildingId),
    [rooms]
  );

  const metrics = useMemo(() => {
    if (accommodationSummary) {
      return accommodationSummary;
    }

    const activeBuildingIds = new Set(activeBuildings.map((b) => b.id));
    const activeRooms = rooms.filter(
      (r) =>
        r.buildingId !== null &&
        activeBuildingIds.has(r.buildingId) &&
        r.status !== 'INACTIVE'
    );
    const activeRoomIds = new Set(activeRooms.map((r) => r.id));
    const activeBeds = beds.filter((b) => activeRoomIds.has(b.roomId));

    const isReservedBed = (b: BedDto) =>
      b.status !== 'OCCUPIED' &&
      b.status !== 'MAINTENANCE' &&
      (b.status === 'RESERVED' || activeReservationByBedId.has(b.id));

    const totalBeds = activeBeds.length;
    const occupiedBeds = activeBeds.filter(
      (b) => b.status === 'OCCUPIED'
    ).length;
    const maintenanceBeds = activeBeds.filter(
      (b) => b.status === 'MAINTENANCE'
    ).length;
    const reservedBeds = activeBeds.filter(isReservedBed).length;
    const vacantBeds = activeBeds.filter(
      (b) =>
        b.status === 'VACANT' &&
        b.assignedStudentId === null &&
        !activeReservationByBedId.has(b.id)
    ).length;

    const availableRooms = activeRooms.filter(
      (r) => r.status === 'AVAILABLE'
    ).length;
    const maintenanceRooms = activeRooms.filter(
      (r) => r.status === 'MAINTENANCE'
    ).length;
    const reservedRooms = activeRooms.filter((r) =>
      activeBeds.some((b) => b.roomId === r.id && isReservedBed(b))
    ).length;
    const occupiedRooms = activeRooms.filter((r) =>
      activeBeds.some((b) => b.roomId === r.id && b.status === 'OCCUPIED')
    ).length;
    const occupancyPct =
      totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

    return {
      totalBuildings: buildings.length,
      activeBuildings: activeBuildings.length,
      totalRooms: activeRooms.length,
      availableRooms,
      reservedRooms,
      occupiedRooms,
      maintenanceRooms,
      totalBeds,
      vacantBeds,
      reservedBeds,
      occupiedBeds,
      maintenanceBeds,
      occupancyPct,
      unassignedRoomsCount: unassignedRooms.length,
    };
  }, [
    accommodationSummary,
    buildings.length,
    activeBuildings,
    rooms,
    beds,
    activeReservationByBedId,
    unassignedRooms.length,
  ]);

  const selectedRoomBuilding = buildingById.get(rmBuildingId);
  const roomFormFloorOptions = useMemo(
    () =>
      selectedRoomBuilding
        ? getFloorOptionsForBuilding(selectedRoomBuilding)
        : [],
    [selectedRoomBuilding]
  );

  const editingRoomObj = editingRoomId ? roomById.get(editingRoomId) ?? null : null;
  const editingRoomHasOccupancy = useMemo(() => {
    if (!editingRoomObj) return false;
    const roomBeds = bedsByRoomId.get(editingRoomObj.id) ?? [];
    return roomBeds.some(
      (b) =>
        b.status === 'OCCUPIED' ||
        b.status === 'RESERVED' ||
        b.assignedStudentId !== null ||
        activeReservationByBedId.has(b.id)
    );
  }, [editingRoomObj, bedsByRoomId, activeReservationByBedId]);

  const editRoomPricingBreakdown = useMemo(() => {
    if (!editingRoomObj) return null;
    return resolveRuleForLocation(pricingRules, {
      billingCycle: editRmCycle,
      onDate: editRmEffDate || todayIso,
      buildingId: rmBuildingId || editingRoomObj.buildingId,
      roomType: rmType || editingRoomObj.roomType,
      roomId: editingRoomObj.id,
      pricingBasis: rmPricingBasis,
    });
  }, [
    editingRoomObj,
    pricingRules,
    editRmCycle,
    editRmEffDate,
    todayIso,
    rmBuildingId,
    rmType,
    rmPricingBasis,
  ]);

  const editingRoomHistory = useMemo(() => {
    if (!editingRoomObj) return [];
    return pricingRules.filter(
      (r) =>
        (r.scope === 'ROOM' && r.roomId === editingRoomObj.id) ||
        (r.scope === 'ROOM_TYPE' &&
          r.roomType === editingRoomObj.roomType.toUpperCase())
    );
  }, [editingRoomObj, pricingRules]);

  const selectedBedBuilding = buildingById.get(bedBuildingId);
  const bedFormFloorOptions = useMemo(
    () =>
      selectedBedBuilding
        ? getFloorOptionsForBuilding(selectedBedBuilding)
        : [],
    [selectedBedBuilding]
  );

  const bedFormAvailableRooms = useMemo(() => {
    if (bedBuildingId === '__UNASSIGNED__') {
      return unassignedRooms;
    }
    if (!bedBuildingId) {
      return [];
    }
    return rooms.filter((r) => {
      if (r.buildingId !== bedBuildingId) return false;
      if (bedFloor && (r.floorLabel || '') !== bedFloor) return false;
      return true;
    });
  }, [rooms, unassignedRooms, bedBuildingId, bedFloor]);

  const selectedBedTargetRoom = useMemo(
    () => rooms.find((r) => r.id === bedRoomId) ?? null,
    [rooms, bedRoomId]
  );

  const editingBedObj = editingBedId ? bedById.get(editingBedId) ?? null : null;
  const editingBedRoom = editingBedObj
    ? roomById.get(editingBedObj.roomId) ?? null
    : null;

  const editBedPricingBreakdown = useMemo(() => {
    if (!editingBedObj || !editingBedRoom) return null;
    return resolveRuleForLocation(pricingRules, {
      billingCycle: editBedCycle,
      onDate: editBedEffDate || todayIso,
      buildingId: editingBedRoom.buildingId,
      roomType: editingBedRoom.roomType,
      roomId: editingBedRoom.id,
      bedId: editingBedObj.id,
      pricingBasis: editingBedRoom.pricingBasis ?? 'PER_BED',
    });
  }, [
    editingBedObj,
    editingBedRoom,
    pricingRules,
    editBedCycle,
    editBedEffDate,
    todayIso,
  ]);

  const editingBedHistory = useMemo(() => {
    if (!editingBedObj || !editingBedRoom) return [];
    return pricingRules.filter(
      (r) =>
        (r.scope === 'BED' && r.bedId === editingBedObj.id) ||
        (r.scope === 'ROOM' && r.roomId === editingBedRoom.id)
    );
  }, [editingBedObj, editingBedRoom, pricingRules]);

  const selectedBedRoomExistingCount = selectedBedTargetRoom
    ? (bedsByRoomId.get(selectedBedTargetRoom.id)?.length ?? 0)
    : 0;

  const isSelectedBedRoomFull =
    !editingBedId &&
    selectedBedTargetRoom !== null &&
    selectedBedRoomExistingCount >= selectedBedTargetRoom.capacity;

  const filterFloorOptions = useMemo(() => {
    if (buildingFilter !== 'ALL') {
      const bld = buildingById.get(buildingFilter);
      const fromBuilding = bld ? getFloorOptionsForBuilding(bld) : [];
      const fromRooms = rooms
        .filter((r) => r.buildingId === buildingFilter && r.floorLabel)
        .map((r) => r.floorLabel!);
      return Array.from(new Set([...fromBuilding, ...fromRooms])).sort(
        (a, b) => parseFloorOrder(a) - parseFloorOrder(b)
      );
    }
    const allFloors = new Set<string>();
    for (const b of buildings) {
      for (const fl of getFloorOptionsForBuilding(b)) {
        allFloors.add(fl);
      }
    }
    for (const r of rooms) {
      if (r.floorLabel) allFloors.add(r.floorLabel);
    }
    return Array.from(allFloors).sort(
      (a, b) => parseFloorOrder(a) - parseFloorOrder(b)
    );
  }, [buildings, rooms, buildingFilter, buildingById]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (buildingFilter !== 'ALL' && r.buildingId !== buildingFilter) {
        return false;
      }
      if (floorFilter !== 'ALL' && (r.floorLabel || '') !== floorFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && r.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [rooms, buildingFilter, floorFilter, statusFilter]);

  const visibleBuildings = useMemo(() => {
    if (buildingFilter === 'ALL') return buildings;
    return buildings.filter((b) => b.id === buildingFilter);
  }, [buildings, buildingFilter]);

  const runAction = async (fn: () => Promise<void>, okMessage: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await fn();
      await onRefresh();
      setSuccess(okMessage);
      onSuccess?.(okMessage);
    } catch (err) {
      const msg =
        err instanceof BillingApiError || err instanceof Error
          ? err.message
          : 'Unable to save accommodation changes.';
      setError(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  // --- Building Handlers ---
  const resetBuildingForm = () => {
    setEditingBuildingId(null);
    setBldCode('');
    setBldName('');
    setBldDesc('');
    setBldFloors('3');
    setBldAddressNotes('');
    setBldActive(true);
  };

  const openAddBuildingForm = () => {
    if (isBuildingLimitReached) return;
    resetBuildingForm();
    setError(null);
    setActiveForm('building');
  };

  const startEditBuilding = (b: BuildingDto) => {
    setEditingBuildingId(b.id);
    setBldCode(b.code);
    setBldName(b.name);
    setBldDesc(b.description ?? '');
    setBldFloors(String(b.totalFloors ?? 1));
    setBldAddressNotes(b.addressNotes ?? '');
    setBldActive(b.isActive);
    setError(null);
    setActiveForm('building');
  };

  const handleBuildingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = bldName.trim();
    const trimmedCode = bldCode.trim().toUpperCase();
    const trimmedAddress = bldAddressNotes.trim();
    const totalFloors = Math.max(1, Number.parseInt(bldFloors, 10) || 1);

    if (!editingBuildingId && !trimmedAddress) {
      setError('Location / Address notes are required when creating a building.');
      return;
    }

    if (editingBuildingId) {
      await runAction(async () => {
        await billingApi.updateBuilding(editingBuildingId, {
          code: trimmedCode,
          name: trimmedName,
          description: bldDesc.trim() || null,
          totalFloors,
          addressNotes: trimmedAddress || null,
          isActive: bldActive,
        });
        resetBuildingForm();
        setActiveForm(null);
      }, `Updated building "${trimmedName}" (${trimmedCode}).`);
    } else {
      await runAction(async () => {
        await billingApi.createBuilding({
          code: trimmedCode,
          name: trimmedName,
          description: bldDesc.trim() || undefined,
          totalFloors,
          addressNotes: trimmedAddress,
        });
        resetBuildingForm();
        setActiveForm(null);
      }, `Created building "${trimmedName}" (${trimmedCode}) with ${totalFloors} floor(s).`);
    }
  };

  // --- Room Handlers ---
  const resetRoomForm = () => {
    setEditingRoomId(null);
    setRmBuildingId('');
    setRmFloor('');
    setRmNumber('');
    setRmType('DOUBLE');
    setRmPricingBasis('PER_BED');
    setRmPolicy('SINGLE_GENDER');
    setRmGender('ANY');
    setRmCapacity('2');
    setRmInitialBeds('2');
    setRmStatus('AVAILABLE');
    setRmNotes('');
    setRmPriceEffDate(todayIso);
    setRmCyclePrices(emptyCycleMap());
    setRmBedPrices({});
    setEditRmOverrideRs('');
    setEditRmEffDate(todayIso);
    setEditRmNotes('');
  };

  const openAddRoomForm = (prefillBuildingId?: string, prefillFloor?: string) => {
    resetRoomForm();
    const targetBld =
      (prefillBuildingId ? buildingById.get(prefillBuildingId) : undefined) ??
      (activeBuildings.length === 1 ? activeBuildings[0] : undefined);
    if (targetBld && targetBld.isActive) {
      setRmBuildingId(targetBld.id);
      const floors = getFloorOptionsForBuilding(targetBld);
      setRmFloor(
        prefillFloor && floors.includes(prefillFloor)
          ? prefillFloor
          : floors[0] ?? 'Floor 1'
      );
    }
    setError(null);
    setActiveForm('room');
  };

  const startEditRoom = (r: RoomDto) => {
    setEditingRoomId(r.id);
    const bld = r.buildingId ? buildingById.get(r.buildingId) : undefined;
    setRmBuildingId(r.buildingId ?? '');
    if (bld) {
      const validFloors = getFloorOptionsForBuilding(bld);
      setRmFloor(
        r.floorLabel && validFloors.includes(r.floorLabel)
          ? r.floorLabel
          : validFloors[0] ?? 'Floor 1'
      );
    } else {
      setRmFloor('');
    }
    setRmNumber(r.roomNumber);
    setRmType(r.roomType);
    setRmPricingBasis(r.pricingBasis ?? 'PER_BED');
    setRmPolicy(r.occupancyPolicy || 'SINGLE_GENDER');
    setRmGender(r.genderRestriction ?? 'ANY');
    setRmCapacity(String(r.capacity));
    setRmInitialBeds(String(bedsByRoomId.get(r.id)?.length ?? 0));
    setRmStatus(
      (r.status as 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE') ??
        'AVAILABLE'
    );
    setRmNotes(r.notes ?? '');
    setEditRmEffDate(todayIso);
    setEditRmOverrideRs('');
    setEditRmNotes('');
    setError(null);
    setActiveForm('room');
  };

  const handleRoomBuildingChange = (nextBuildingId: string) => {
    setRmBuildingId(nextBuildingId);
    const bld = buildingById.get(nextBuildingId);
    if (bld) {
      const floors = getFloorOptionsForBuilding(bld);
      setRmFloor(floors[0] ?? 'Floor 1');
    } else {
      setRmFloor('');
    }
  };

  const handleRoomCapacityChange = (nextVal: string) => {
    setRmCapacity(nextVal);
    if (!editingRoomId) {
      const parsedCap = Math.max(1, Number.parseInt(nextVal, 10) || 1);
      const parsedBeds = Math.max(1, Number.parseInt(rmInitialBeds, 10) || 1);
      if (parsedBeds > parsedCap) {
        setRmInitialBeds(String(parsedCap));
      }
    }
  };

  const handleRoomSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const selectedBld = buildingById.get(rmBuildingId);
    if (!selectedBld || !selectedBld.isActive) {
      setError('Please select an active building before saving a room.');
      return;
    }
    const validFloors = getFloorOptionsForBuilding(selectedBld);
    if (!rmFloor || !validFloors.includes(rmFloor)) {
      setError(
        `Please select a valid floor for ${selectedBld.name} (Floor 1 to Floor ${selectedBld.totalFloors ?? 1}).`
      );
      return;
    }
    const capacity = Math.max(1, Number.parseInt(rmCapacity, 10) || 1);

    if (editingRoomId) {
      await runAction(async () => {
        await billingApi.updateRoom(editingRoomId, {
          buildingId: selectedBld.id,
          blockName: selectedBld.name,
          roomNumber: rmNumber.trim(),
          floorLabel: rmFloor,
          roomType: rmType,
          pricingBasis: rmPricingBasis,
          occupancyPolicy: rmPolicy,
          genderRestriction: rmGender === 'ANY' ? null : rmGender,
          capacity,
          status: rmStatus,
          notes: rmNotes.trim() || null,
        });
        resetRoomForm();
        setActiveForm(null);
      }, `Updated room "${rmNumber.trim()}" in ${selectedBld.name} (${rmFloor}).`);
    } else {
      const initialBedCount = Math.max(
        1,
        Math.min(capacity, Number.parseInt(rmInitialBeds, 10) || 1)
      );
      const roomPricing = CYCLES.filter(
        (c) => rmCyclePrices[c].trim() !== ''
      ).map((c) => ({
        billingCycle: c,
        amountPaise: rupeesInputToPaise(rmCyclePrices[c]),
        effectiveFrom: rmPriceEffDate || todayIso,
      }));
      const bedPricing =
        rmPricingBasis === 'PER_BED'
          ? Array.from({ length: initialBedCount }, (_, idx) => idx).flatMap(
              (idx) => {
                const map = rmBedPrices[idx];
                if (!map) return [];
                return CYCLES.filter((c) => map[c].trim() !== '').map((c) => ({
                  bedIndex: idx,
                  billingCycle: c,
                  amountPaise: rupeesInputToPaise(map[c]),
                  effectiveFrom: rmPriceEffDate || todayIso,
                }));
              }
            )
          : [];

      await runAction(async () => {
        await billingApi.createRoom({
          buildingId: selectedBld.id,
          blockName: selectedBld.name,
          roomNumber: rmNumber.trim(),
          floorLabel: rmFloor,
          roomType: rmType,
          pricingBasis: rmPricingBasis,
          occupancyPolicy: rmPolicy,
          genderRestriction: rmGender === 'ANY' ? null : rmGender,
          capacity,
          initialBedCount,
          roomPricing,
          bedPricing,
          notes: rmNotes.trim() || null,
        });
        resetRoomForm();
        setActiveForm(null);
      }, `Created room "${rmNumber.trim()}" (${rmPricingBasis}) in ${selectedBld.name} (${rmFloor}) with ${initialBedCount} bed(s).`);
    }
  };

  const handleSaveRoomOverride = async () => {
    if (!editingRoomObj || !editRmOverrideRs.trim()) return;
    await runAction(async () => {
      await billingApi.createPricingRule({
        scope: 'ROOM',
        roomId: editingRoomObj.id,
        billingCycle: editRmCycle,
        amountPaise: rupeesInputToPaise(editRmOverrideRs),
        effectiveFrom: editRmEffDate || todayIso,
        notes: editRmNotes.trim() || `Room ${editingRoomObj.roomNumber} override`,
        autoClosePrevious: true,
      });
      setEditRmOverrideRs('');
      setEditRmNotes('');
    }, `Saved ${editRmCycle} override for Room ${editingRoomObj.roomNumber}.`);
  };

  const handleRemoveRule = async (ruleId: string, label: string) => {
    await runAction(async () => {
      await billingApi.updatePricingRule(ruleId, { isActive: false });
    }, `Deactivated pricing rule (${label}) and restored inherited pricing.`);
  };

  // --- Bed Handlers ---
  const resetBedForm = () => {
    setEditingBedId(null);
    setBedBuildingId('');
    setBedFloor('');
    setBedRoomId('');
    setBedCode('');
    setBedNotes('');
    setBedStatus('VACANT');
    setBedCreateEffDate(todayIso);
    setBedCreateCyclePrices(emptyCycleMap());
    setEditBedOverrideRs('');
    setEditBedEffDate(todayIso);
    setEditBedPriceNotes('');
  };

  const openAddBedForm = (prefillRoom?: RoomDto) => {
    resetBedForm();
    if (prefillRoom) {
      if (prefillRoom.buildingId) {
        setBedBuildingId(prefillRoom.buildingId);
        setBedFloor(prefillRoom.floorLabel ?? 'Floor 1');
      } else {
        setBedBuildingId('__UNASSIGNED__');
        setBedFloor('');
      }
      setBedRoomId(prefillRoom.id);
      const count = bedsByRoomId.get(prefillRoom.id)?.length ?? 0;
      setBedCode(`${prefillRoom.roomNumber.replace(/\s+/g, '')}-B${count + 1}`);
    } else if (activeBuildings.length === 1) {
      const bld = activeBuildings[0]!;
      const floors = getFloorOptionsForBuilding(bld);
      const firstFloor = floors[0] ?? 'Floor 1';
      setBedBuildingId(bld.id);
      setBedFloor(firstFloor);
      const firstRoom = rooms.find(
        (r) => r.buildingId === bld.id && (r.floorLabel || '') === firstFloor
      );
      if (firstRoom) setBedRoomId(firstRoom.id);
    }
    setError(null);
    setActiveForm('bed');
  };

  const startEditBed = (bed: BedDto) => {
    setEditingBedId(bed.id);
    setBedRoomId(bed.roomId);
    setBedCode(bed.bedCode);
    setBedStatus(bed.status === 'OCCUPIED' ? 'VACANT' : bed.status);
    setBedNotes(bed.notes ?? '');
    setEditBedOverrideRs('');
    setEditBedEffDate(todayIso);
    setEditBedPriceNotes('');
    setError(null);
    setActiveForm('bed');
  };

  const handleBedBuildingChange = (nextBuildingId: string) => {
    setBedBuildingId(nextBuildingId);
    setBedRoomId('');
    if (nextBuildingId === '__UNASSIGNED__') {
      setBedFloor('');
      if (unassignedRooms[0]) setBedRoomId(unassignedRooms[0].id);
      return;
    }
    const bld = buildingById.get(nextBuildingId);
    if (bld) {
      const firstFloor = getFloorOptionsForBuilding(bld)[0] ?? 'Floor 1';
      setBedFloor(firstFloor);
      const matching = rooms.find(
        (r) => r.buildingId === bld.id && (r.floorLabel || '') === firstFloor
      );
      if (matching) setBedRoomId(matching.id);
    } else {
      setBedFloor('');
    }
  };

  const handleBedFloorChange = (nextFloor: string) => {
    setBedFloor(nextFloor);
    const matching = rooms.find(
      (r) =>
        r.buildingId === bedBuildingId &&
        (!nextFloor || (r.floorLabel || '') === nextFloor)
    );
    setBedRoomId(matching?.id ?? '');
  };

  const handleBedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (editingBedId) {
      await runAction(async () => {
        await billingApi.updateBed(editingBedId, {
          bedCode: bedCode.trim(),
          status: bedStatus,
          notes: bedNotes.trim() || null,
        });
        resetBedForm();
        setActiveForm(null);
      }, `Updated bed "${bedCode.trim()}".`);
    } else {
      if (!bedRoomId) {
        setError('Please select a room before creating a bed.');
        return;
      }
      if (isSelectedBedRoomFull) {
        setError(
          `Room ${selectedBedTargetRoom?.roomNumber} has already reached its capacity (${selectedBedTargetRoom?.capacity} beds).`
        );
        return;
      }
      const bedPricing =
        (selectedBedTargetRoom?.pricingBasis ?? 'PER_BED') === 'PER_BED'
          ? CYCLES.filter((c) => bedCreateCyclePrices[c].trim() !== '').map(
              (c) => ({
                billingCycle: c,
                amountPaise: rupeesInputToPaise(bedCreateCyclePrices[c]),
                effectiveFrom: bedCreateEffDate || todayIso,
              })
            )
          : [];

      await runAction(async () => {
        await billingApi.createBed({
          roomId: bedRoomId,
          buildingId:
            bedBuildingId && bedBuildingId !== '__UNASSIGNED__'
              ? bedBuildingId
              : null,
          floorLabel: bedFloor || null,
          bedCode: bedCode.trim(),
          notes: bedNotes.trim() || null,
          bedPricing,
        });
        resetBedForm();
        setActiveForm(null);
      }, `Added bed "${bedCode.trim()}".`);
    }
  };

  const handleSaveBedOverride = async () => {
    if (!editingBedObj || !editBedOverrideRs.trim()) return;
    await runAction(async () => {
      await billingApi.createPricingRule({
        scope: 'BED',
        bedId: editingBedObj.id,
        billingCycle: editBedCycle,
        amountPaise: rupeesInputToPaise(editBedOverrideRs),
        effectiveFrom: editBedEffDate || todayIso,
        notes: editBedPriceNotes.trim() || `Bed ${editingBedObj.bedCode} override`,
        autoClosePrevious: true,
      });
      setEditBedOverrideRs('');
      setEditBedPriceNotes('');
    }, `Saved ${editBedCycle} override for Bed ${editingBedObj.bedCode}.`);
  };

  // --- Fee Plan, Pricing Rule & Bulk Pricing Handlers ---
  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      await billingApi.createFeePlan({
        name: planName,
        description: planDesc || undefined,
        billingCycle: planCycle,
        defaultAmountPaise: rupeesInputToPaise(planAmountRs),
        lateFeePaise: Math.max(0, rupeesInputToPaise(planLateFeeRs)),
        gracePeriodDays: Math.max(0, Number(planGraceDays) || 0),
      });
      setPlanName('');
      setPlanDesc('');
    }, `Created fee plan "${planName}".`);
  };

  const handleCreateRule = async (e: FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      await billingApi.createPricingRule({
        feePlanId: ruleFeePlanId || null,
        scope: ruleScope,
        buildingId: ruleScope === 'BUILDING' ? ruleBuildingId || null : null,
        roomType: ruleScope === 'ROOM_TYPE' ? ruleRoomType : null,
        roomId: ruleScope === 'ROOM' ? ruleRoomId || null : null,
        bedId: ruleScope === 'BED' ? ruleBedId || null : null,
        billingCycle: ruleCycle,
        amountPaise: rupeesInputToPaise(ruleAmountRs),
        effectiveFrom: ruleEffectiveFrom,
        effectiveTo: ruleEffectiveTo.trim() || null,
        notes: ruleNotes || undefined,
        autoClosePrevious: ruleAutoClosePrev,
      });
      setRuleNotes('');
      setRuleEffectiveTo('');
    }, 'Saved effective-dated pricing rule.');
  };

  const handlePreviewBulkPricing = async () => {
    setBusy(true);
    setError(null);
    setBulkConfirmed(false);
    try {
      const res = await billingApi.previewBulkPricing({
        targetScope: bulkScope,
        targetIds: bulkSelectedIds,
        roomTypes: bulkScope === 'ROOM_TYPE' ? bulkSelectedIds : undefined,
        billingCycle: bulkCycle,
        mode: bulkMode,
        amountPaise: rupeesInputToPaise(bulkAmountRs),
        effectiveFrom: bulkEffectiveFrom,
      });
      setBulkPreviewItems(res.preview.items);
    } catch (err) {
      const msg =
        err instanceof BillingApiError || err instanceof Error
          ? err.message
          : 'Unable to preview bulk pricing.';
      setError(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyBulkPricing = async () => {
    if (!bulkConfirmed || !bulkPreviewItems?.length) return;
    await runAction(async () => {
      await billingApi.applyBulkPricing({
        targetScope: bulkScope,
        targetIds: bulkSelectedIds,
        roomTypes: bulkScope === 'ROOM_TYPE' ? bulkSelectedIds : undefined,
        billingCycle: bulkCycle,
        mode: bulkMode,
        amountPaise: rupeesInputToPaise(bulkAmountRs),
        effectiveFrom: bulkEffectiveFrom,
        confirmExplicit: true,
      });
      setBulkPreviewItems(null);
      setBulkConfirmed(false);
      setBulkSelectedIds([]);
    }, `Applied bulk ${bulkCycle} pricing update to ${bulkPreviewItems.length} target(s).`);
  };

  const toggleBulkTarget = (id: string) => {
    setBulkPreviewItems(null);
    setBulkConfirmed(false);
    setBulkSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleBuildingExpanded = (buildingId: string) => {
    setCollapsedBuildings((prev) => ({
      ...prev,
      [buildingId]: !prev[buildingId],
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Rooms &amp; Accommodation
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600">
            Manage buildings, floors, rooms, beds, and effective-dated pricing rules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Rooms and accommodation view"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected="true"
              className="min-h-[40px] rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-xs"
            >
              Buildings, Rooms &amp; Beds
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onRefresh()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Top Subscription & Inventory Summary */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        <DashboardStatCard
          title="Current Plan"
          value={planNameLabel}
          helperText={
            activeSubscription
              ? activeSubscription.effectiveLifecycle
              : 'Subscription unavailable'
          }
          icon={CreditCard}
          tone="blue"
        />

        <DashboardStatCard
          title="Building Usage"
          value={
            maxBuildingsAllowed !== null
              ? `${usedBuildingsCount} / ${maxBuildingsAllowed}`
              : `${usedBuildingsCount} / —`
          }
          helperText={
            remainingBuildingCapacity !== null
              ? `${remainingBuildingCapacity} remaining`
              : 'Plan limits unavailable'
          }
          icon={ShieldAlert}
          tone="amber"
          footer={
            <div className="h-2 w-full overflow-hidden rounded-full bg-amber-100">
              <div
                className={`h-full rounded-full ${
                  isBuildingLimitReached ? 'bg-orange-600' : 'bg-emerald-600'
                }`}
                style={{ width: `${buildingUsagePct}%` }}
              />
            </div>
          }
        />

        <DashboardStatCard
          title="Buildings"
          value={metrics.activeBuildings}
          helperText={
            metrics.totalBuildings === metrics.activeBuildings
              ? `${metrics.activeBuildings} active`
              : `${metrics.activeBuildings} active · ${metrics.totalBuildings} total`
          }
          icon={Building2}
          tone="purple"
        />

        <DashboardStatCard
          title="Rooms"
          value={metrics.totalRooms}
          helperText={`${metrics.availableRooms} available · ${metrics.reservedRooms} reserved`}
          icon={DoorOpen}
          tone="cyan"
        />

        <DashboardStatCard
          title="Beds"
          value={metrics.totalBeds}
          helperText={`${metrics.vacantBeds} vacant · ${metrics.reservedBeds} reserved`}
          icon={Layers}
          tone="emerald"
        />

        <DashboardStatCard
          title="Occupancy"
          value={`${metrics.occupancyPct}%`}
          helperText={`${metrics.occupiedBeds} of ${metrics.totalBeds} occupied`}
          icon={CheckCircle2}
          tone="rose"
        />
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success}
        </div>
      )}

      <div className="space-y-5">
          {/* Subscription Building Limit Notice */}
          {isBuildingLimitReached && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 text-sm text-amber-950 shadow-xs">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">
                    {maxBuildingsAllowed === null
                      ? 'Building Creation Locked — Active Subscription Required'
                      : `Building Limit Reached (${usedBuildingsCount} / ${maxBuildingsAllowed} on ${planNameLabel})`}
                  </p>
                  <p className="mt-0.5 text-xs sm:text-sm text-amber-900">
                    {maxBuildingsAllowed === null
                      ? 'Subscription entitlement limits could not be verified. Check your Subscription & Plan status before adding buildings.'
                      : `Your ${planNameLabel} plan allows up to ${maxBuildingsAllowed} building(s). Upgrade your plan to register additional hostel buildings.`}
                  </p>
                </div>
              </div>
              {onNavigateModule && (
                <button
                  type="button"
                  onClick={() => onNavigateModule('subscription')}
                  className="inline-flex min-h-[40px] self-start sm:self-auto shrink-0 items-center gap-1.5 rounded-xl bg-amber-800 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-amber-900 cursor-pointer"
                >
                  Upgrade Plan <ArrowUpRight className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {/* Unassigned Legacy Rooms Banner */}
          {unassignedRooms.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs space-y-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-amber-950">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
                  <h3 className="text-sm font-bold">
                    Unassigned Rooms Detected ({unassignedRooms.length})
                  </h3>
                </div>
                <span className="text-xs text-slate-600">
                  Assign these rooms to an active building &amp; floor without affecting existing beds or residents.
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {unassignedRooms.map((room) => (
                  <div
                    key={room.id}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        Room {room.roomNumber}
                      </span>
                      <span className="ml-1.5 text-slate-600">
                        ({room.blockName} · {room.floorLabel || 'No floor'} ·{' '}
                        {bedsByRoomId.get(room.id)?.length ?? 0}/{room.capacity} beds)
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={activeBuildings.length === 0}
                      onClick={() => startEditRoom(room)}
                      className="min-h-[36px] rounded-lg bg-blue-700 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
                    >
                      Assign Building
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Primary Action Bar & Filter Controls */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busy || isBuildingLimitReached}
                onClick={openAddBuildingForm}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Add Building
              </button>

              <button
                type="button"
                disabled={busy || activeBuildings.length === 0}
                onClick={() => openAddRoomForm()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <DoorOpen className="h-4 w-4 text-teal-600" /> Add Room
              </button>

              <button
                type="button"
                disabled={busy || rooms.length === 0}
                onClick={() => openAddBedForm()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <BedDouble className="h-4 w-4 text-emerald-600" /> Add Bed
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <select
                value={buildingFilter}
                onChange={(e) => {
                  setBuildingFilter(e.target.value);
                  setFloorFilter('ALL');
                }}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800"
              >
                <option value="ALL">All Buildings ({buildings.length})</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
              <select
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800"
              >
                <option value="ALL">All Floors</option>
                {filterFloorOptions.map((fl) => (
                  <option key={fl} value={fl}>
                    {fl}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800"
              >
                <option value="ALL">All Room Statuses</option>
                <option value="AVAILABLE">AVAILABLE</option>
                <option value="FULL">FULL</option>
                <option value="MAINTENANCE">MAINTENANCE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>
          </div>

          {/* Focused Active Form Drawer: Building */}
          {activeForm === 'building' && (
            <form
              onSubmit={handleBuildingSubmit}
              className="rounded-2xl border border-slate-300 bg-white p-5 shadow-md"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 text-slate-900">
                  <Building2 className="h-4 w-4" />
                  <h3 className="text-sm font-semibold">
                    {editingBuildingId
                      ? 'Edit Building Details'
                      : 'Create New Building'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetBuildingForm();
                    setActiveForm(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  <X className="h-4 w-4" /> Close
                </button>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Building Name *
                  </label>
                  <input
                    required
                    value={bldName}
                    onChange={(e) => setBldName(e.target.value)}
                    placeholder="e.g. KTK Residency Block A"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Building Code *
                    </label>
                    <input
                      required
                      value={bldCode}
                      onChange={(e) => setBldCode(e.target.value.toUpperCase())}
                      placeholder="e.g. KTK-A"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Total Floors *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={bldFloors}
                      onChange={(e) => setBldFloors(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Location / Address Notes *
                  </label>
                  <input
                    required={!editingBuildingId}
                    value={bldAddressNotes}
                    onChange={(e) => setBldAddressNotes(e.target.value)}
                    placeholder="e.g. North Wing, Campus Road"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Description (optional)
                  </label>
                  <input
                    value={bldDesc}
                    onChange={(e) => setBldDesc(e.target.value)}
                    placeholder="e.g. Senior undergraduate wing"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              {editingBuildingId && (
                <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={bldActive}
                    onChange={(e) => setBldActive(e.target.checked)}
                  />
                  Building is active and open for room creation / admissions
                </label>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {editingBuildingId && (
                    <button
                      type="button"
                      disabled={busy || isDeleting}
                      onClick={() =>
                        openDeleteConfirm({
                          kind: 'BUILDING',
                          id: editingBuildingId,
                          label: bldName.trim() || bldCode.trim() || 'Building',
                          detail: 'Only empty buildings without rooms or historical records can be permanently deleted.',
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Building
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetBuildingForm();
                      setActiveForm(null);
                    }}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {editingBuildingId ? 'Save Building Changes' : 'Create Building'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Focused Active Form Drawer: Room (Create + Pricing OR Edit + Controlled Conversion + Pricing) */}
          {activeForm === 'room' && (
            <div className="space-y-4 rounded-2xl border border-slate-300 bg-white p-5 shadow-md">
              <form onSubmit={handleRoomSubmit}>
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 text-slate-900">
                    <DoorOpen className="h-4 w-4" />
                    <h3 className="text-sm font-semibold">
                      {editingRoomId
                        ? 'Edit Room, Pricing Basis & Building Assignment'
                        : 'Create Room, Initial Beds & Pricing Configuration'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      resetRoomForm();
                      setActiveForm(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" /> Close
                  </button>
                </div>

                {editingRoomId && !rmBuildingId && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    This legacy room has no assigned building yet. Choose an active Building and Floor below to link it safely while preserving all existing beds and resident history.
                  </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Building *
                    </label>
                    <select
                      required
                      value={rmBuildingId}
                      onChange={(e) => handleRoomBuildingChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Select building...</option>
                      {activeBuildings.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code}) · {b.totalFloors ?? 1} floor(s)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Floor *
                    </label>
                    <select
                      required
                      disabled={!selectedRoomBuilding}
                      value={rmFloor}
                      onChange={(e) => setRmFloor(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    >
                      <option value="">
                        {selectedRoomBuilding
                          ? 'Select floor...'
                          : 'Select a building first'}
                      </option>
                      {roomFormFloorOptions.map((fl) => (
                        <option key={fl} value={fl}>
                          {fl}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Room Number / Code *
                    </label>
                    <input
                      required
                      value={rmNumber}
                      onChange={(e) => setRmNumber(e.target.value)}
                      placeholder="e.g. 101 or A-101"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Room Type *
                    </label>
                    <select
                      value={rmType}
                      onChange={(e) => setRmType(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {ROOM_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Occupancy Policy *
                    </label>
                    <select
                      value={rmPolicy}
                      onChange={(e) => setRmPolicy(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {OCCUPANCY_POLICIES.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Gender Restriction
                    </label>
                    <select
                      value={rmGender}
                      onChange={(e) => setRmGender(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="ANY">Any / Open</option>
                      <option value="MALE">Male Only</option>
                      <option value="FEMALE">Female Only</option>
                      <option value="COED">Co-Ed / Shared</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Room Capacity (Max Beds) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      required
                      value={rmCapacity}
                      onChange={(e) => handleRoomCapacityChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  {!editingRoomId ? (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Number of Beds to Create *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, Number.parseInt(rmCapacity, 10) || 1)}
                        required
                        value={rmInitialBeds}
                        onChange={(e) => setRmInitialBeds(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Creates {rmNumber.trim() || 'Room'}-B1..B
                        {Math.max(
                          1,
                          Math.min(
                            Number.parseInt(rmCapacity, 10) || 1,
                            Number.parseInt(rmInitialBeds, 10) || 1
                          )
                        )}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Room Status
                      </label>
                      <select
                        value={rmStatus}
                        onChange={(e) =>
                          setRmStatus(
                            e.target.value as
                              | 'AVAILABLE'
                              | 'FULL'
                              | 'MAINTENANCE'
                              | 'INACTIVE'
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="AVAILABLE">AVAILABLE</option>
                        <option value="FULL">FULL</option>
                        <option value="MAINTENANCE">MAINTENANCE</option>
                        <option value="INACTIVE">INACTIVE</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Pricing Basis *
                    </label>
                    <select
                      value={rmPricingBasis}
                      disabled={Boolean(editingRoomId && editingRoomHasOccupancy)}
                      onChange={(e) =>
                        setRmPricingBasis(e.target.value as PricingBasis)
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    >
                      <option value="PER_BED">Per Bed (Shared / Bed Overrides)</option>
                      <option value="PER_ROOM">Per Room (Room Tariff Only)</option>
                    </select>
                    {editingRoomId && editingRoomHasOccupancy && (
                      <p className="mt-1 text-[11px] text-amber-700">
                        Locked: room has active allocations or reservations.
                      </p>
                    )}
                  </div>
                </div>

                {/* Create Room: Initial Pricing Configuration */}
                {!editingRoomId && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                          Pricing Configuration ({rmPricingBasis === 'PER_ROOM' ? 'Per Room' : 'Per Bed'})
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          Configure explicit tariffs independently per billing period (leave blank to inherit Room Type / Building / Default pricing).
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-600">
                          Effective From:
                        </span>
                        <input
                          type="date"
                          value={rmPriceEffDate}
                          onChange={(e) => setRmPriceEffDate(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                    </div>

                    {/* Inherited Room-Type Preview */}
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {CYCLES.map((c) => {
                        const res = resolveRuleForLocation(pricingRules, {
                          billingCycle: c,
                          onDate: rmPriceEffDate || todayIso,
                          buildingId: rmBuildingId || null,
                          roomType: rmType,
                          pricingBasis: rmPricingBasis,
                        });
                        return (
                          <span
                            key={c}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                          >
                            {c} Inherited:{' '}
                            <strong className="text-slate-900">
                              {res.resolved
                                ? `${formatPaise(res.resolved.amountPaise)} (${res.resolved.scope})`
                                : 'None'}
                            </strong>
                          </span>
                        );
                      })}
                    </div>

                    {/* Room Tariff Inputs */}
                    <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                      {CYCLES.map((c) => (
                        <div key={c}>
                          <label className="mb-1 block text-[11px] font-medium text-slate-700">
                            Room {c} (INR)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            value={rmCyclePrices[c]}
                            onChange={(e) =>
                              setRmCyclePrices((prev) => ({
                                ...prev,
                                [c]: e.target.value,
                              }))
                            }
                            placeholder="Inherited"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Dynamic Per-Bed Initial Price Overrides */}
                    {rmPricingBasis === 'PER_BED' && (
                      <div className="mt-4">
                        <p className="mb-2 text-xs font-semibold text-slate-800">
                          Individual Initial Bed Overrides (optional — inherits Room / Room Type price if blank)
                        </p>
                        <div className="space-y-2">
                          {Array.from(
                            {
                              length: Math.max(
                                1,
                                Math.min(
                                  Number.parseInt(rmCapacity, 10) || 1,
                                  Number.parseInt(rmInitialBeds, 10) || 1
                                )
                              ),
                            },
                            (_, idx) => idx
                          ).map((idx) => {
                            const codePreview = `${(rmNumber.trim() || 'Room').replace(/\s+/g, '')}-B${idx + 1}`;
                            const bedMap = rmBedPrices[idx] ?? emptyCycleMap();
                            return (
                              <div
                                key={idx}
                                className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5 md:grid-cols-5"
                              >
                                <span className="text-xs font-semibold text-slate-900">
                                  {codePreview}
                                </span>
                                {CYCLES.map((c) => (
                                  <input
                                    key={c}
                                    type="number"
                                    min={0}
                                    step="1"
                                    value={bedMap[c]}
                                    onChange={(e) =>
                                      setRmBedPrices((prev) => ({
                                        ...prev,
                                        [idx]: {
                                          ...(prev[idx] ?? emptyCycleMap()),
                                          [c]: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder={`${c} (INR)`}
                                    className="rounded border border-slate-300 px-2 py-1 text-xs"
                                  />
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Notes (optional)
                  </label>
                  <input
                    value={rmNotes}
                    onChange={(e) => setRmNotes(e.target.value)}
                    placeholder="e.g. Corner room, attached bath"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {editingRoomId && (
                      <button
                        type="button"
                        disabled={busy || isDeleting}
                        onClick={() =>
                          openDeleteConfirm({
                            kind: 'ROOM',
                            id: editingRoomId,
                            label: `Room ${rmNumber.trim() || editingRoomObj?.roomNumber || ''}`,
                            detail: 'Only rooms with vacant beds and no reservations or historical records can be permanently deleted.',
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Room
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetRoomForm();
                        setActiveForm(null);
                      }}
                      className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || !rmBuildingId || !rmFloor}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {editingRoomId ? 'Save Room Details' : 'Create Room & Beds'}
                    </button>
                  </div>
                </div>
              </form>

              {/* Edit Room: Live Price Preview, Room Override Controls & History */}
              {editingRoomObj && editRoomPricingBreakdown && (
                <div className="border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
                        Room Pricing &amp; Inheritance ({rmPricingBasis === 'PER_ROOM' ? 'Per Room' : 'Per Bed'})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Published tariffs apply to future admissions only; existing student agreed rates and issued invoices remain unchanged.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={editRmCycle}
                        onChange={(e) =>
                          setEditRmCycle(e.target.value as BillingCycle)
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        {CYCLES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={editRmEffDate}
                        onChange={(e) => setEditRmEffDate(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  {/* Inheritance Breakdown Card */}
                  <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs md:grid-cols-4">
                    <div>
                      <span className="text-slate-500">Room Type Default</span>
                      <p className="mt-0.5 font-semibold text-slate-900">
                        {editRoomPricingBreakdown.roomTypeRule
                          ? formatPaise(
                              editRoomPricingBreakdown.roomTypeRule.amountPaise
                            )
                          : editRoomPricingBreakdown.buildingRule
                            ? `${formatPaise(editRoomPricingBreakdown.buildingRule.amountPaise)} (Building)`
                            : editRoomPricingBreakdown.hostelRule
                              ? `${formatPaise(editRoomPricingBreakdown.hostelRule.amountPaise)} (Default)`
                              : 'Not Configured'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Room Override</span>
                      <p className="mt-0.5 font-semibold text-slate-900">
                        {editRoomPricingBreakdown.roomRule
                          ? formatPaise(
                              editRoomPricingBreakdown.roomRule.amountPaise
                            )
                          : 'None (Inherited)'}
                      </p>
                      {editRoomPricingBreakdown.roomRule && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleRemoveRule(
                              editRoomPricingBreakdown.roomRule!.id,
                              `Room ${editingRoomObj.roomNumber} ${editRmCycle}`
                            )
                          }
                          className="mt-1 text-[11px] font-medium text-rose-700 hover:underline"
                        >
                          Remove Override
                        </button>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-500">Resolved Tariff</span>
                      <p className="mt-0.5 text-sm font-bold text-emerald-700">
                        {editRoomPricingBreakdown.resolved
                          ? formatPaise(
                              editRoomPricingBreakdown.resolved.amountPaise
                            )
                          : 'No Applicable Price'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Pricing Source</span>
                      <p className="mt-0.5 font-semibold text-slate-900">
                        {editRoomPricingBreakdown.resolved?.scope ?? 'NONE'}
                      </p>
                    </div>
                  </div>

                  {/* Schedule / Set Room Override */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={editRmOverrideRs}
                      onChange={(e) => setEditRmOverrideRs(e.target.value)}
                      placeholder={`New ${editRmCycle} Room Override (INR)`}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      value={editRmNotes}
                      onChange={(e) => setEditRmNotes(e.target.value)}
                      placeholder="Optional note / reason"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy || !editRmOverrideRs.trim()}
                      onClick={() => void handleSaveRoomOverride()}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                    >
                      Save / Schedule Override
                    </button>
                  </div>

                  {editingRoomHistory.length > 0 && (
                    <div className="mt-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                        <History className="h-3.5 w-3.5" /> Room Pricing History
                      </div>
                      <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-[11px]">
                        {editingRoomHistory.map((h) => (
                          <div
                            key={h.id}
                            className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1"
                          >
                            <span>
                              {h.scope} · {h.billingCycle} · {h.effectiveFrom} →{' '}
                              {h.effectiveTo ?? 'Ongoing'}
                              {!h.isActive ? ' (Inactive)' : ''}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatPaise(h.amountPaise, h.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Focused Active Form Drawer: Bed (Add + Pricing OR Edit + Override + History) */}
          {activeForm === 'bed' && (
            <div className="space-y-4 rounded-2xl border border-slate-300 bg-white p-5 shadow-md">
              <form onSubmit={handleBedSubmit}>
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 text-slate-900">
                    <BedDouble className="h-4 w-4" />
                    <h3 className="text-sm font-semibold">
                      {editingBedId
                        ? `Edit Bed (${bedCode}) — Room ${editingBedRoom?.roomNumber ?? ''}`
                        : 'Add Bed to Room'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      resetBedForm();
                      setActiveForm(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" /> Close
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                  {!editingBedId && (
                    <>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Building *
                        </label>
                        <select
                          required
                          value={bedBuildingId}
                          onChange={(e) => handleBedBuildingChange(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">Select building...</option>
                          {buildings.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.code})
                            </option>
                          ))}
                          {unassignedRooms.length > 0 && (
                            <option value="__UNASSIGNED__">
                              Unassigned Legacy Rooms ({unassignedRooms.length})
                            </option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Floor
                        </label>
                        <select
                          disabled={
                            !bedBuildingId || bedBuildingId === '__UNASSIGNED__'
                          }
                          value={bedFloor}
                          onChange={(e) => handleBedFloorChange(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                        >
                          <option value="">
                            {bedBuildingId === '__UNASSIGNED__'
                              ? 'Legacy / Any floor'
                              : 'All floors in building'}
                          </option>
                          {bedFormFloorOptions.map((fl) => (
                            <option key={fl} value={fl}>
                              {fl}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Room *
                        </label>
                        <select
                          required
                          value={bedRoomId}
                          onChange={(e) => setBedRoomId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">Select room...</option>
                          {bedFormAvailableRooms.map((r) => {
                            const count = bedsByRoomId.get(r.id)?.length ?? 0;
                            return (
                              <option key={r.id} value={r.id}>
                                Room {r.roomNumber} ({r.pricingBasis ?? 'PER_BED'} ·{' '}
                                {count}/{r.capacity} beds)
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Bed Code *
                    </label>
                    <input
                      required
                      value={bedCode}
                      onChange={(e) => setBedCode(e.target.value)}
                      placeholder="e.g. 101-B1"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  {editingBedId && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Bed Status
                      </label>
                      <select
                        value={bedStatus}
                        onChange={(e) =>
                          setBedStatus(
                            e.target.value as
                              | 'VACANT'
                              | 'RESERVED'
                              | 'MAINTENANCE'
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="VACANT">VACANT</option>
                        <option value="RESERVED">RESERVED</option>
                        <option value="MAINTENANCE">MAINTENANCE</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Notes (optional)
                    </label>
                    <input
                      value={bedNotes}
                      onChange={(e) => setBedNotes(e.target.value)}
                      placeholder="e.g. Window side lower bunk"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {/* Add Bed: Pricing Configuration */}
                {!editingBedId && selectedBedTargetRoom && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    {(selectedBedTargetRoom.pricingBasis ?? 'PER_BED') ===
                    'PER_ROOM' ? (
                      <p className="text-xs text-slate-700">
                        <strong>Room {selectedBedTargetRoom.roomNumber} uses Per Room pricing.</strong>{' '}
                        The room-level tariff applies to the entire accommodation; individual bed pricing is disabled.
                      </p>
                    ) : (
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                              Optional Individual Bed Pricing (Per Bed)
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              Leave any period blank to inherit Room or Room Type pricing.
                            </p>
                          </div>
                          <input
                            type="date"
                            value={bedCreateEffDate}
                            onChange={(e) => setBedCreateEffDate(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="mt-2.5 grid grid-cols-2 gap-2 md:grid-cols-4">
                          {CYCLES.map((c) => {
                            const inherited = resolveRuleForLocation(
                              pricingRules,
                              {
                                billingCycle: c,
                                onDate: bedCreateEffDate || todayIso,
                                buildingId: selectedBedTargetRoom.buildingId,
                                roomType: selectedBedTargetRoom.roomType,
                                roomId: selectedBedTargetRoom.id,
                                pricingBasis: 'PER_BED',
                              }
                            ).resolved;
                            return (
                              <div key={c}>
                                <label className="mb-1 block text-[11px] font-medium text-slate-700">
                                  {c} (INR)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="1"
                                  value={bedCreateCyclePrices[c]}
                                  onChange={(e) =>
                                    setBedCreateCyclePrices((prev) => ({
                                      ...prev,
                                      [c]: e.target.value,
                                    }))
                                  }
                                  placeholder={
                                    inherited
                                      ? `Inherited: ${inherited.amountPaise / 100}`
                                      : 'Inherited'
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {isSelectedBedRoomFull && (
                  <p className="mt-3 text-xs font-medium text-rose-700">
                    Room {selectedBedTargetRoom?.roomNumber} is already at full configured capacity ({selectedBedTargetRoom?.capacity} beds).
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {editingBedId && (
                      <button
                        type="button"
                        disabled={busy || isDeleting}
                        onClick={() =>
                          openDeleteConfirm({
                            kind: 'BED',
                            id: editingBedId,
                            label: bedCode.trim() || editingBedObj?.bedCode || 'Bed',
                            detail: editingBedRoom
                              ? `Room ${editingBedRoom.roomNumber}`
                              : undefined,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Bed
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetBedForm();
                        setActiveForm(null);
                      }}
                      className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || isSelectedBedRoomFull}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {editingBedId ? 'Save Bed Details' : 'Add Bed'}
                    </button>
                  </div>
                </div>
              </form>

              {/* Edit Bed: Inheritance Breakdown, Override & History */}
              {editingBedObj && editingBedRoom && editBedPricingBreakdown && (
                <div className="border-t border-slate-200 pt-4">
                  {(editingBedRoom.pricingBasis ?? 'PER_BED') === 'PER_ROOM' ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      <strong>Bed-level pricing disabled:</strong> Room{' '}
                      {editingBedRoom.roomNumber} is configured as{' '}
                      <strong>Per Room</strong>. Manage tariff overrides in Edit Room.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
                            Bed Pricing &amp; Inheritance ({editingBedObj.bedCode})
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Published tariff applies to future admissions only; existing student agreed rates remain protected.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={editBedCycle}
                            onChange={(e) =>
                              setEditBedCycle(e.target.value as BillingCycle)
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          >
                            {CYCLES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <input
                            type="date"
                            value={editBedEffDate}
                            onChange={(e) => setEditBedEffDate(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs md:grid-cols-4">
                        <div>
                          <span className="text-slate-500">Inherited Price</span>
                          <p className="mt-0.5 font-semibold text-slate-900">
                            {editBedPricingBreakdown.roomRule
                              ? `${formatPaise(editBedPricingBreakdown.roomRule.amountPaise)} (Room)`
                              : editBedPricingBreakdown.roomTypeRule
                                ? `${formatPaise(editBedPricingBreakdown.roomTypeRule.amountPaise)} (Room Type)`
                                : 'None'}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Bed Override</span>
                          <p className="mt-0.5 font-semibold text-slate-900">
                            {editBedPricingBreakdown.bedRule
                              ? formatPaise(editBedPricingBreakdown.bedRule.amountPaise)
                              : 'None (Inherited)'}
                          </p>
                          {editBedPricingBreakdown.bedRule && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleRemoveRule(
                                  editBedPricingBreakdown.bedRule!.id,
                                  `Bed ${editingBedObj.bedCode} ${editBedCycle}`
                                )
                              }
                              className="mt-1 text-[11px] font-medium text-rose-700 hover:underline"
                            >
                              Remove Override
                            </button>
                          )}
                        </div>
                        <div>
                          <span className="text-slate-500">Resolved Tariff</span>
                          <p className="mt-0.5 text-sm font-bold text-emerald-700">
                            {editBedPricingBreakdown.resolved
                              ? formatPaise(editBedPricingBreakdown.resolved.amountPaise)
                              : 'No Applicable Price'}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Pricing Source</span>
                          <p className="mt-0.5 font-semibold text-slate-900">
                            {editBedPricingBreakdown.resolved?.scope ?? 'NONE'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={editBedOverrideRs}
                          onChange={(e) => setEditBedOverrideRs(e.target.value)}
                          placeholder={`New ${editBedCycle} Bed Override (INR)`}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={editBedPriceNotes}
                          onChange={(e) => setEditBedPriceNotes(e.target.value)}
                          placeholder="Optional note / reason"
                          className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy || !editBedOverrideRs.trim()}
                          onClick={() => void handleSaveBedOverride()}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                        >
                          Save / Schedule Bed Override
                        </button>
                      </div>

                      {editingBedHistory.length > 0 && (
                        <div className="mt-3">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                            <History className="h-3.5 w-3.5" /> Bed Pricing History
                          </div>
                          <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-[11px]">
                            {editingBedHistory.map((h) => (
                              <div
                                key={h.id}
                                className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-1"
                              >
                                <span>
                                  {h.scope} · {h.billingCycle} · {h.effectiveFrom} →{' '}
                                  {h.effectiveTo ?? 'Ongoing'}
                                  {!h.isActive ? ' (Inactive)' : ''}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {formatPaise(h.amountPaise, h.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Hierarchical Drill-Down Inventory: Buildings -> Floors -> Rooms -> Beds */}
          <div className="space-y-4">
            {visibleBuildings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <Building2 className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-900">
                  No buildings registered yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Register your first hostel building to start creating floors, rooms, and beds.
                </p>
              </div>
            ) : (
              visibleBuildings.map((b) => {
                const isCollapsed = Boolean(collapsedBuildings[b.id]);
                const buildingRooms = filteredRooms.filter(
                  (r) => r.buildingId === b.id
                );
                const allBuildingRooms = rooms.filter(
                  (r) => r.buildingId === b.id
                );
                const allBuildingBeds = allBuildingRooms.flatMap(
                  (r) => bedsByRoomId.get(r.id) ?? []
                );
                const occupiedBuildingBeds = allBuildingBeds.filter(
                  (bed) => bed.status === 'OCCUPIED'
                ).length;

                const definedFloors = getFloorOptionsForBuilding(b);
                const extraRoomFloors = buildingRooms
                  .map((r) => r.floorLabel || 'Unassigned Floor')
                  .filter((fl) => !definedFloors.includes(fl));
                const floorsToDisplay = (
                  floorFilter === 'ALL'
                    ? Array.from(new Set([...definedFloors, ...extraRoomFloors]))
                    : [floorFilter]
                ).sort((x, y) => parseFloorOrder(x) - parseFloorOrder(y));

                return (
                  <div
                    key={b.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                  >
                    <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <button
                        type="button"
                        onClick={() => toggleBuildingExpanded(b.id)}
                        className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-200/80">
                          <Building2 className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-bold text-slate-900">
                              {b.name}
                            </span>
                            <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">
                              {b.code}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                b.isActive
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-slate-100 text-slate-600'
                              }`}
                            >
                              {b.isActive ? 'ACTIVE' : 'INACTIVE'}
                            </span>
                            {isCollapsed ? (
                              <ChevronRight className="h-4 w-4 text-slate-500" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-slate-500" />
                            )}
                          </div>
                          <p className="mt-1 text-xs sm:text-sm text-slate-600">
                            {b.totalFloors ?? 1} floor(s) · {allBuildingRooms.length}{' '}
                            room(s) · {allBuildingBeds.length} bed(s) (
                            {occupiedBuildingBeds} occupied)
                            {b.addressNotes ? ` · ${b.addressNotes}` : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        {b.isActive && (
                          <button
                            type="button"
                            onClick={() => openAddRoomForm(b.id)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add Room
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditBuilding(b)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit Building
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openDeleteConfirm({
                              kind: 'BUILDING',
                              id: b.id,
                              label: `${b.name} (${b.code})`,
                              detail:
                                buildingRooms.length > 0
                                  ? `Currently has ${buildingRooms.length} room(s).`
                                  : undefined,
                            })
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-200 p-4 sm:p-5">
                        {floorsToDisplay.map((floorName) => {
                          const floorRooms = buildingRooms.filter(
                            (r) =>
                              (r.floorLabel || 'Unassigned Floor') === floorName
                          );
                          const floorBeds = floorRooms.flatMap(
                            (r) => bedsByRoomId.get(r.id) ?? []
                          );
                          const floorOccupied = floorBeds.filter(
                            (bed) => bed.status === 'OCCUPIED'
                          ).length;

                          return (
                            <div
                              key={floorName}
                              className="py-5 first:pt-0 last:pb-0"
                            >
                              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800">
                                    {floorName}
                                  </span>
                                  <span className="text-xs sm:text-sm text-slate-600">
                                    {floorRooms.length} room(s) · {floorBeds.length}{' '}
                                    bed(s) · {floorOccupied} occupied
                                  </span>
                                </div>
                                {b.isActive && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAddRoomForm(b.id, floorName)
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Plus className="h-3.5 w-3.5 text-blue-600" />{' '}
                                    Add Room on {floorName}
                                  </button>
                                )}
                              </div>

                              {floorRooms.length === 0 ? (
                                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-3.5 py-3 text-xs text-slate-500">
                                  No rooms on {floorName} matching current filters.
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                                  {floorRooms.map((room) => {
                                    const roomBeds =
                                      bedsByRoomId.get(room.id) ?? [];
                                    const basis = room.pricingBasis ?? 'PER_BED';
                                    const roomMonthly = resolveRuleForLocation(
                                      pricingRules,
                                      {
                                        billingCycle: 'MONTHLY',
                                        onDate: todayIso,
                                        buildingId: room.buildingId,
                                        roomType: room.roomType,
                                        roomId: room.id,
                                        pricingBasis: basis,
                                      }
                                    ).resolved;

                                    return (
                                      <div
                                        key={room.id}
                                        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                                      >
                                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                                          <div className="flex items-start gap-2.5 min-w-0">
                                            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200/80">
                                              <DoorOpen className="h-4 w-4" aria-hidden="true" />
                                            </span>
                                            <div className="min-w-0">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-sm sm:text-base font-bold text-slate-900">
                                                  Room {room.roomNumber}
                                                </span>
                                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                                  {room.roomType}
                                                </span>
                                                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                                  {basis === 'PER_ROOM'
                                                    ? 'Per Room'
                                                    : 'Per Bed'}
                                                </span>
                                                <span
                                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                                    room.status === 'AVAILABLE'
                                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                      : room.status === 'FULL'
                                                        ? 'border-blue-200 bg-blue-50 text-blue-700'
                                                        : room.status === 'MAINTENANCE'
                                                          ? 'border-amber-200 bg-amber-50 text-amber-700'
                                                          : 'border-slate-200 bg-slate-100 text-slate-600'
                                                  }`}
                                                >
                                                  {room.status}
                                                </span>
                                              </div>
                                              <p className="mt-1 text-xs text-slate-600">
                                                {roomBeds.length}/{room.capacity} beds ·{' '}
                                                {roomMonthly
                                                  ? `${formatPaise(roomMonthly.amountPaise)}/mo (${roomMonthly.scope})`
                                                  : 'No Monthly Tariff'}
                                              </p>
                                            </div>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                            {roomBeds.length < room.capacity && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  openAddBedForm(room)
                                                }
                                                className="min-h-[34px] rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                              >
                                                + Bed
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => startEditRoom(room)}
                                              className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                            >
                                              Edit
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                openDeleteConfirm({
                                                  kind: 'ROOM',
                                                  id: room.id,
                                                  label: `Room ${room.roomNumber}`,
                                                  detail: `${b.name} · ${roomBeds.length} bed(s)`,
                                                })
                                              }
                                              className="min-h-[34px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                                            >
                                              Delete
                                            </button>
                                          </div>
                                        </div>

                                        <div className="mt-3 space-y-2">
                                          {roomBeds.length === 0 ? (
                                            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs italic text-slate-500">
                                              No beds created in this room yet.
                                            </p>
                                          ) : (
                                            roomBeds.map((bed) => {
                                              const occupant =
                                                bed.assignedStudentId
                                                  ? studentById.get(
                                                      bed.assignedStudentId
                                                    )
                                                  : undefined;
                                              const activeRes =
                                                activeReservationByBedId.get(
                                                  bed.id
                                                );
                                              const bedMonthly =
                                                resolveRuleForLocation(
                                                  pricingRules,
                                                  {
                                                    billingCycle: 'MONTHLY',
                                                    onDate: todayIso,
                                                    buildingId: room.buildingId,
                                                    roomType: room.roomType,
                                                    roomId: room.id,
                                                    bedId: bed.id,
                                                    pricingBasis: basis,
                                                  }
                                                ).resolved;

                                              return (
                                                <div
                                                  key={bed.id}
                                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                                                >
                                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                    <BedDouble
                                                      className="h-4 w-4 shrink-0 text-slate-500"
                                                      aria-hidden="true"
                                                    />
                                                    <span className="font-semibold text-slate-900">
                                                      {bed.bedCode}
                                                    </span>
                                                    <span
                                                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                                        bed.status === 'VACANT'
                                                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                          : bed.status ===
                                                              'RESERVED'
                                                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                                                            : bed.status ===
                                                                'OCCUPIED'
                                                              ? 'border-blue-200 bg-blue-50 text-blue-700'
                                                              : 'border-slate-200 bg-slate-100 text-slate-600'
                                                      }`}
                                                    >
                                                      {bed.status}
                                                    </span>
                                                    {basis === 'PER_BED' &&
                                                      bedMonthly && (
                                                        <span className="text-xs font-medium text-slate-700">
                                                          {formatPaise(
                                                            bedMonthly.amountPaise
                                                          )}
                                                          /mo ({bedMonthly.scope})
                                                        </span>
                                                      )}
                                                    {occupant && (
                                                      <span className="text-slate-700 font-medium">
                                                        · {occupant.fullName}
                                                      </span>
                                                    )}
                                                    {!occupant && activeRes && (
                                                      <span className="text-amber-800">
                                                        · Reserved until{' '}
                                                        {new Date(
                                                          activeRes.expiresAt
                                                        ).toLocaleString()}
                                                      </span>
                                                    )}
                                                  </div>
                                                  {bed.status !== 'OCCUPIED' && (
                                                    <div className="flex items-center gap-2.5 shrink-0">
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          startEditBed(bed)
                                                        }
                                                        className="text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                                                      >
                                                        Edit
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          openDeleteConfirm({
                                                            kind: 'BED',
                                                            id: bed.id,
                                                            label: bed.bedCode,
                                                            detail: `${b.name} · Room ${room.roomNumber}`,
                                                          })
                                                        }
                                                        className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                                                      >
                                                        Delete
                                                      </button>
                                                    </div>
                                                  )}
                                                </div>
                                              );
                                            })
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

      {/* Collapsible Fee Plans & Pricing Section */}
      <section
        aria-label="Fee Plans & Pricing"
        className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
      >
        <button
          type="button"
          aria-expanded={pricingExpanded}
          onClick={() => setPricingExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 px-4 py-4 sm:px-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
              <Tag className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Fee Plans &amp; Pricing
              </h3>
              <p className="text-xs text-slate-600 truncate">
                {feePlans.length} fee plan{feePlans.length === 1 ? '' : 's'} ·{' '}
                {pricingRules.length} pricing rule
                {pricingRules.length === 1 ? '' : 's'} · Effective-dated &amp;
                bulk tariff management
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
            <span>{pricingExpanded ? 'Hide' : 'Manage'}</span>
            {pricingExpanded ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>

        {pricingExpanded && (
          <div className="border-t border-slate-200 bg-slate-50/40 p-4 sm:p-5 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Fee Plans Column */}
            <div className="space-y-4">
              <form
                onSubmit={handleCreatePlan}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center gap-2 text-slate-900">
                  <Tag className="h-4 w-4" />
                  <h3 className="text-sm font-semibold">Create Fee Plan</h3>
                </div>
                <div className="mt-3 space-y-2.5">
                  <input
                    required
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="Plan name (e.g. Double AC Monthly)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={planCycle}
                      onChange={(e) =>
                        setPlanCycle(e.target.value as BillingCycle)
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                    >
                      {CYCLES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      value={planAmountRs}
                      onChange={(e) => setPlanAmountRs(e.target.value)}
                      placeholder="Amount (INR)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={planLateFeeRs}
                      onChange={(e) => setPlanLateFeeRs(e.target.value)}
                      placeholder="Late fee (INR)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      value={planGraceDays}
                      onChange={(e) => setPlanGraceDays(e.target.value)}
                      placeholder="Grace days"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <input
                    value={planDesc}
                    onChange={(e) => setPlanDesc(e.target.value)}
                    placeholder="Optional description"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Fee Plan
                  </button>
                </div>
              </form>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">
                  Fee Plans ({feePlans.length})
                </h3>
                <div className="mt-3 space-y-2">
                  {feePlans.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">
                          {p.billingCycle} · Grace {p.gracePeriodDays}d · Late fee{' '}
                          {formatPaise(p.lateFeePaise, p.currency)}
                        </p>
                      </div>
                      <span className="font-semibold text-slate-900">
                        {formatPaise(p.defaultAmountPaise, p.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Create / Schedule Pricing Rule Column */}
            <div className="space-y-4">
              <form
                onSubmit={handleCreateRule}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Create / Schedule Effective-Dated Pricing Rule
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Per Bed: BED &gt; ROOM &gt; ROOM_TYPE &gt; BUILDING &gt; HOSTEL_DEFAULT · Per Room: ROOM &gt; ROOM_TYPE &gt; BUILDING &gt; HOSTEL_DEFAULT
                </p>
                <div className="mt-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={ruleScope}
                      onChange={(e) =>
                        setRuleScope(e.target.value as PricingScope)
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                    >
                      {SCOPES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      value={ruleCycle}
                      onChange={(e) =>
                        setRuleCycle(e.target.value as BillingCycle)
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                    >
                      {CYCLES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <select
                    value={ruleFeePlanId}
                    onChange={(e) => setRuleFeePlanId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">All / Optional Fee Plan</option>
                    {feePlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.billingCycle})
                      </option>
                    ))}
                  </select>

                  {ruleScope === 'BUILDING' && (
                    <select
                      required
                      value={ruleBuildingId}
                      onChange={(e) => setRuleBuildingId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Select building...</option>
                      {buildings.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {ruleScope === 'ROOM_TYPE' && (
                    <select
                      value={ruleRoomType}
                      onChange={(e) => setRuleRoomType(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {ROOM_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  )}

                  {ruleScope === 'ROOM' && (
                    <select
                      required
                      value={ruleRoomId}
                      onChange={(e) => setRuleRoomId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Select room...</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.blockName} · {r.roomNumber} ({r.pricingBasis ?? 'PER_BED'})
                        </option>
                      ))}
                    </select>
                  )}

                  {ruleScope === 'BED' && (
                    <select
                      required
                      value={ruleBedId}
                      onChange={(e) => setRuleBedId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Select bed...</option>
                      {beds.map((b) => {
                        const rm = roomById.get(b.roomId);
                        return (
                          <option key={b.id} value={b.id}>
                            {rm ? `Room ${rm.roomNumber} · ` : ''}
                            {b.bedCode}
                          </option>
                        );
                      })}
                    </select>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      required
                      value={ruleAmountRs}
                      onChange={(e) => setRuleAmountRs(e.target.value)}
                      placeholder="Rate (INR)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="date"
                      required
                      value={ruleEffectiveFrom}
                      onChange={(e) => setRuleEffectiveFrom(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="date"
                      value={ruleEffectiveTo}
                      onChange={(e) => setRuleEffectiveTo(e.target.value)}
                      title="Optional effective end date"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <input
                    value={ruleNotes}
                    onChange={(e) => setRuleNotes(e.target.value)}
                    placeholder="Optional pricing rule notes"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={ruleAutoClosePrev}
                      onChange={(e) => setRuleAutoClosePrev(e.target.checked)}
                    />
                    Automatically end-date prior open-ended rule on day before Effective From
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Save Pricing Rule
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Pricing Management Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">
              Pricing Rules &amp; History ({pricingRules.length})
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Scope</th>
                    <th className="py-2 pr-3 font-medium">Target</th>
                    <th className="py-2 pr-3 font-medium">Period</th>
                    <th className="py-2 pr-3 font-medium">Amount</th>
                    <th className="py-2 pr-3 font-medium">Effective From</th>
                    <th className="py-2 pr-3 font-medium">Effective Until</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pricingRules.map((rule) => {
                    const bld = rule.buildingId
                      ? buildingById.get(rule.buildingId)
                      : undefined;
                    const rm = rule.roomId ? roomById.get(rule.roomId) : undefined;
                    const bd = rule.bedId ? bedById.get(rule.bedId) : undefined;
                    const targetLabel =
                      rule.scope === 'BED'
                        ? `Bed ${bd?.bedCode ?? rule.bedId}`
                        : rule.scope === 'ROOM'
                          ? `Room ${rm?.roomNumber ?? rule.roomId}`
                          : rule.scope === 'ROOM_TYPE'
                            ? `Type ${rule.roomType}`
                            : rule.scope === 'BUILDING'
                              ? `Bldg ${bld?.name ?? rule.buildingId}`
                              : 'Hostel Default';

                    const isScheduled =
                      rule.isActive && rule.effectiveFrom > todayIso;
                    const isExpired =
                      rule.isActive &&
                      Boolean(rule.effectiveTo && rule.effectiveTo < todayIso);
                    const statusLabel = !rule.isActive
                      ? 'INACTIVE'
                      : isScheduled
                        ? 'SCHEDULED'
                        : isExpired
                          ? 'EXPIRED'
                          : 'ACTIVE';

                    return (
                      <tr key={rule.id}>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {rule.scope}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          {targetLabel}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {rule.billingCycle}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {formatPaise(rule.amountPaise, rule.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {rule.effectiveFrom}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {rule.effectiveTo ?? 'Ongoing'}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              statusLabel === 'ACTIVE'
                                ? 'bg-emerald-50 text-emerald-700'
                                : statusLabel === 'SCHEDULED'
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </td>
                        <td className="py-2.5">
                          {rule.isActive && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleRemoveRule(rule.id, targetLabel)
                              }
                              className="text-xs font-medium text-rose-700 hover:underline disabled:opacity-45"
                            >
                              Deactivate
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bulk Pricing Preview & Confirmation */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900">
              Bulk Pricing Preview &amp; Update
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Preview tariff updates across Room Types, Buildings, Rooms, or Beds before committing. Existing student agreed rates and issued invoices are never modified.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-5">
              <select
                value={bulkScope}
                onChange={(e) => {
                  setBulkScope(
                    e.target.value as 'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED'
                  );
                  setBulkSelectedIds([]);
                  setBulkPreviewItems(null);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="ROOM_TYPE">Room Types</option>
                <option value="BUILDING">Buildings</option>
                <option value="ROOM">Rooms</option>
                <option value="BED">Beds</option>
              </select>
              <select
                value={bulkCycle}
                onChange={(e) => {
                  setBulkCycle(e.target.value as BillingCycle);
                  setBulkPreviewItems(null);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {CYCLES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={bulkMode}
                onChange={(e) => {
                  setBulkMode(
                    e.target.value as 'INCREASE' | 'DECREASE' | 'SET'
                  );
                  setBulkPreviewItems(null);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="INCREASE">Increase By (INR)</option>
                <option value="DECREASE">Decrease By (INR)</option>
                <option value="SET">Set Exact Amount (INR)</option>
              </select>
              <input
                type="number"
                min={0}
                value={bulkAmountRs}
                onChange={(e) => {
                  setBulkAmountRs(e.target.value);
                  setBulkPreviewItems(null);
                }}
                placeholder="Amount (INR)"
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
              <input
                type="date"
                value={bulkEffectiveFrom}
                onChange={(e) => {
                  setBulkEffectiveFrom(e.target.value);
                  setBulkPreviewItems(null);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {bulkScope === 'ROOM_TYPE' &&
                ROOM_TYPES.map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    onClick={() => toggleBulkTarget(rt)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      bulkSelectedIds.includes(rt)
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {rt}
                  </button>
                ))}
              {bulkScope === 'BUILDING' &&
                buildings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => toggleBulkTarget(b.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      bulkSelectedIds.includes(b.id)
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              {bulkScope === 'ROOM' &&
                rooms.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleBulkTarget(r.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      bulkSelectedIds.includes(r.id)
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {r.blockName} · {r.roomNumber}
                  </button>
                ))}
              {bulkScope === 'BED' &&
                beds
                  .filter(
                    (bd) =>
                      (roomById.get(bd.roomId)?.pricingBasis ?? 'PER_BED') ===
                      'PER_BED'
                  )
                  .map((bd) => (
                    <button
                      key={bd.id}
                      type="button"
                      onClick={() => toggleBulkTarget(bd.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        bulkSelectedIds.includes(bd.id)
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {bd.bedCode}
                    </button>
                  ))}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={busy || bulkSelectedIds.length === 0}
                onClick={() => void handlePreviewBulkPricing()}
                className="rounded-lg border border-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-45"
              >
                Generate Bulk Preview ({bulkSelectedIds.length} selected)
              </button>
            </div>

            {bulkPreviewItems && bulkPreviewItems.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="space-y-1.5 text-xs">
                  {bulkPreviewItems.map((item) => (
                    <div
                      key={item.targetId}
                      className="flex items-center justify-between rounded bg-white px-3 py-1.5"
                    >
                      <span className="font-medium text-slate-900">
                        {item.label}
                      </span>
                      <span>
                        {item.currentAmountPaise !== null
                          ? formatPaise(item.currentAmountPaise)
                          : 'None'}{' '}
                        →{' '}
                        <strong className="text-emerald-700">
                          {formatPaise(item.proposedAmountPaise)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={bulkConfirmed}
                      onChange={(e) => setBulkConfirmed(e.target.checked)}
                    />
                    I confirm these published tariff updates (existing student agreed rates remain protected)
                  </label>
                  <button
                    type="button"
                    disabled={busy || !bulkConfirmed}
                    onClick={() => void handleApplyBulkPricing()}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                  >
                    Confirm &amp; Apply Bulk Pricing
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        )}
      </section>

      {/* Safe Delete Confirmation Dialog */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-accommodation-title"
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
                    id="delete-accommodation-title"
                    className="text-sm font-bold text-slate-900"
                  >
                    Delete{' '}
                    {deleteTarget.kind === 'BUILDING'
                      ? 'Building'
                      : deleteTarget.kind === 'ROOM'
                        ? 'Room'
                        : 'Bed'}
                  </h3>
                  <p className="text-xs font-medium text-slate-600">
                    {deleteTarget.label}
                    {deleteTarget.detail ? ` — ${deleteTarget.detail}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteModalError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Permanent Action:</strong> This deletion cannot be undone.
              Historical student allocations, admissions, invoices, and pricing
              history are protected—if any dependencies exist, deletion will be
              blocked safely.
            </div>

            {deleteModalError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                {deleteModalError}
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteModalError(null);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
