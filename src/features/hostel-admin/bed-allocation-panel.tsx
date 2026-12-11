import { useMemo, useState, type FormEvent } from 'react';
import { BedDouble, Calculator, CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import {
  formatPaise,
  type BedDto,
  type BuildingDto,
  type FeePlanDto,
  type RoomDto,
  type StudentDto,
} from '../../lib/hostel-billing-api';
import {
  AdmissionsApiError,
  type AllocationPreviewDto,
  type BedReservationDto,
} from '../../lib/admissions-api';

interface BedAllocationPanelProps {
  readonly admissionsApi: ReturnType<
    typeof import('../../lib/admissions-api').createHostelAdmissionsApi
  >;
  readonly buildings: BuildingDto[];
  readonly rooms: RoomDto[];
  readonly beds: BedDto[];
  readonly students: StudentDto[];
  readonly feePlans: FeePlanDto[];
  readonly reservations: BedReservationDto[];
  readonly preselectedStudentId?: string | null;
  readonly onRefresh: () => Promise<void>;
  readonly onError?: (msg: string) => void;
  readonly onSuccess?: (msg: string) => void;
}

export function BedAllocationPanel({
  admissionsApi,
  buildings,
  rooms,
  beds,
  students,
  feePlans,
  reservations,
  preselectedStudentId,
  onRefresh,
  onError,
  onSuccess,
}: BedAllocationPanelProps) {
  const [busy, setBusy] = useState(false);

  // Temporary Reservation Form
  const [resStudentId, setResStudentId] = useState(
    preselectedStudentId ?? ''
  );
  const [resBedId, setResBedId] = useState('');
  const [resHours, setResHours] = useState('24');
  const [resNotes, setResNotes] = useState('');

  // Guided Confirmed Allocation Flow
  const [allocStudentId, setAllocStudentId] = useState(
    preselectedStudentId ?? ''
  );
  const [buildingId, setBuildingId] = useState('ALL');
  const [floorLabel, setFloorLabel] = useState('ALL');
  const [roomId, setRoomId] = useState('');
  const [bedId, setBedId] = useState('');
  const [feePlanId, setFeePlanId] = useState('');
  const [startDate, setStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<AllocationPreviewDto | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.studentId, s])),
    [students]
  );

  const activeReservations = useMemo(() => {
    const now = Date.now();
    return reservations.filter(
      (r) => r.status === 'ACTIVE' && new Date(r.expiresAt).getTime() > now
    );
  }, [reservations]);

  const activeResByBedId = useMemo(
    () => new Map(activeReservations.map((r) => [r.bedId, r])),
    [activeReservations]
  );

  // Eligible students awaiting bed first, then others
  const awaitingBedStudents = useMemo(
    () => students.filter((s) => s.residencyStatus === 'APPLICANT'),
    [students]
  );

  const eligibleReserveBeds = useMemo(() => {
    return beds.filter(
      (b) =>
        b.status === 'VACANT' &&
        !activeResByBedId.has(b.id)
    );
  }, [beds, activeResByBedId]);

  const floorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rooms) {
      if (buildingId === 'ALL' || r.buildingId === buildingId) {
        set.add(r.floorLabel || 'Ground');
      }
    }
    return Array.from(set);
  }, [rooms, buildingId]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (r.status === 'INACTIVE' || r.status === 'MAINTENANCE') return false;
      if (buildingId !== 'ALL' && r.buildingId !== buildingId) return false;
      if (
        floorLabel !== 'ALL' &&
        (r.floorLabel || 'Ground') !== floorLabel
      ) {
        return false;
      }
      return true;
    });
  }, [rooms, buildingId, floorLabel]);

  const candidateBedsForSelectedRoom = useMemo(() => {
    return beds.filter((b) => {
      if (roomId && b.roomId !== roomId) return false;
      if (b.status === 'OCCUPIED' || b.status === 'MAINTENANCE') return false;
      const held = activeResByBedId.get(b.id);
      if (held && held.studentId !== allocStudentId) return false;
      return true;
    });
  }, [beds, roomId, activeResByBedId, allocStudentId]);

  const runAction = async (fn: () => Promise<void>, okMessage: string) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      onSuccess?.(okMessage);
    } catch (err) {
      onError?.(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Allocation operation failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleReserve = async (e: FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      await admissionsApi.createReservation({
        studentId: resStudentId,
        bedId: resBedId,
        hoursValid: Math.max(1, Number(resHours) || 24),
        notes: resNotes || undefined,
      });
      setResBedId('');
      setResNotes('');
    }, 'Created temporary bed hold.');
  };

  const handlePreview = async (e: FormEvent) => {
    e.preventDefault();
    setConfirmReady(false);
    setBusy(true);
    try {
      const res = await admissionsApi.previewAllocation({
        studentId: allocStudentId,
        bedId,
        feePlanId,
        startDate,
      });
      setPreview(res.preview);
    } catch (err) {
      setPreview(null);
      onError?.(
        err instanceof AdmissionsApiError || err instanceof Error
          ? err.message
          : 'Unable to calculate allocation pricing.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!preview) return;
    await runAction(async () => {
      const result = await admissionsApi.confirmAllocation({
        studentId: allocStudentId,
        bedId,
        feePlanId,
        startDate,
        dueDate,
        idempotencyKey: `alloc:${allocStudentId}:${bedId}:${startDate}:${feePlanId}`,
        notes: notes || undefined,
      });
      setPreview(null);
      setConfirmReady(false);
      onSuccess?.(
        `Bed confirmed & first invoice ${result.invoice.invoiceNumber ?? result.invoice.id} generated for ${formatPaise(result.invoice.amountDuePaise)}.`
      );
    }, 'Confirmed bed allocation and generated first invoice.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">
          Temporary Bed Holds &amp; Confirmed Allocation
        </h2>
        <p className="text-xs text-slate-500">
          Place 24h candidate bed reservations (1 student may hold multiple candidate beds; no bed can be reserved by 2 students) or run the guided bed confirmation + first invoice workflow.
        </p>
      </div>

      {/* Confirmed Allocation Workflow */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-slate-900">
          <BedDouble className="h-4 w-4" />
          <h3 className="text-sm font-semibold">
            Confirmed Bed Allocation &amp; First Invoice
          </h3>
        </div>

        <form onSubmit={handlePreview} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="text-xs text-slate-600">
              1. Student ({awaitingBedStudents.length} awaiting bed)
              <select
                required
                value={allocStudentId}
                onChange={(e) => {
                  setAllocStudentId(e.target.value);
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select student...</option>
                {students.map((s) => (
                  <option key={s.studentId} value={s.studentId}>
                    {s.fullName} ({s.studentCode}) —{' '}
                    {s.residencyStatus === 'APPLICANT'
                      ? 'Approved · Awaiting Bed'
                      : s.residencyStatus}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              2. Building
              <select
                value={buildingId}
                onChange={(e) => {
                  setBuildingId(e.target.value);
                  setFloorLabel('ALL');
                  setRoomId('');
                  setBedId('');
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="ALL">All Active Buildings</option>
                {buildings
                  .filter((b) => b.isActive)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              3. Floor
              <select
                value={floorLabel}
                onChange={(e) => {
                  setFloorLabel(e.target.value);
                  setRoomId('');
                  setBedId('');
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="ALL">All Floors</option>
                {floorOptions.map((fl) => (
                  <option key={fl} value={fl}>
                    {fl}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              4. Room
              <select
                required
                value={roomId}
                onChange={(e) => {
                  setRoomId(e.target.value);
                  setBedId('');
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select room...</option>
                {filteredRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.blockName} · {r.floorLabel || 'Ground'} · Room{' '}
                    {r.roomNumber} ({r.roomType},{' '}
                    {r.occupancyPolicy === 'CO_LIVING'
                      ? 'Co-Living'
                      : 'Single-Gender'}
                    )
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              5. Available Bed
              <select
                required
                value={bedId}
                onChange={(e) => {
                  setBedId(e.target.value);
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select available bed...</option>
                {candidateBedsForSelectedRoom.map((b) => {
                  const heldByMe =
                    activeResByBedId.get(b.id)?.studentId === allocStudentId;
                  return (
                    <option key={b.id} value={b.id}>
                      {b.bedCode}
                      {heldByMe ? ' (Held for this student)' : ''}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              6. Fee Plan
              <select
                required
                value={feePlanId}
                onChange={(e) => {
                  setFeePlanId(e.target.value);
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Select fee plan...</option>
                {feePlans
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.billingCycle} ·{' '}
                      {formatPaise(p.defaultAmountPaise, p.currency)})
                    </option>
                  ))}
              </select>
            </label>

            <label className="text-xs text-slate-600">
              7. Residency Start Date
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPreview(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="text-xs text-slate-600">
              8. First Invoice Due Date
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>

            <label className="text-xs text-slate-600">
              Allocation Notes
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional admission note"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busy || !allocStudentId || !bedId || !feePlanId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Calculator className="h-3.5 w-3.5" /> Preview Pricing, Override &amp;
            First Invoice
          </button>
        </form>

        {preview && (
          <div className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-emerald-950">
                Allocation Preview · {preview.studentName}
              </span>
              {preview.isProRata && (
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-semibold text-indigo-800">
                  Mid-Cycle Pro-Rata ({preview.stayDays}/{preview.totalPeriodDays}{' '}
                  days)
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-white p-3 sm:grid-cols-4">
              <div>
                <span className="text-slate-500">Accommodation</span>
                <p className="font-semibold text-slate-900">
                  {preview.building?.name ?? preview.room.blockName} · Room{' '}
                  {preview.room.roomNumber} · {preview.bed.bedCode}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Standard Cycle Rate</span>
                <p className="font-semibold text-slate-900">
                  {formatPaise(preview.standardCycleRatePaise, preview.currency)}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Student Fee Override</span>
                <p className="font-semibold text-slate-900">
                  {preview.activeOverride
                    ? formatPaise(
                        preview.activeOverride.adjustedAmountPaise,
                        preview.currency
                      )
                    : 'None'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">First Invoice Total</span>
                <p className="text-base font-bold text-emerald-700">
                  {formatPaise(
                    preview.firstInvoiceAmountPaise,
                    preview.currency
                  )}
                </p>
              </div>
            </div>

            {!confirmReady ? (
              <button
                type="button"
                onClick={() => setConfirmReady(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Confirm Bed &amp;
                Generate First Invoice
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-emerald-950">
                  Confirm allocation, release any other holds for this student,
                  and issue first invoice?
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirm()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Yes, Confirm Now
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReady(false)}
                  className="text-slate-700 underline"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Temporary Candidate Bed Reservations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleReserve}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2 text-slate-900">
            <Clock className="h-4 w-4" />
            <h3 className="text-sm font-semibold">
              Place Temporary Candidate Bed Hold
            </h3>
          </div>
          <div className="mt-3 space-y-2.5">
            <select
              required
              value={resStudentId}
              onChange={(e) => setResStudentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select student...</option>
              {students.map((s) => (
                <option key={s.studentId} value={s.studentId}>
                  {s.fullName} ({s.studentCode}) — {s.residencyStatus}
                </option>
              ))}
            </select>
            <select
              required
              value={resBedId}
              onChange={(e) => setResBedId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select vacant bed...</option>
              {eligibleReserveBeds.map((b) => {
                const room = rooms.find((r) => r.id === b.roomId);
                return (
                  <option key={b.id} value={b.id}>
                    {room ? `${room.blockName} · Room ${room.roomNumber} · ` : ''}
                    {b.bedCode}
                  </option>
                );
              })}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min={1}
                max={168}
                value={resHours}
                onChange={(e) => setResHours(e.target.value)}
                placeholder="Hours"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                value={resNotes}
                onChange={(e) => setResNotes(e.target.value)}
                placeholder="Hold reason / option note"
                className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Reserve Bed Temporarily
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-900">
            Active Temporary Holds ({activeReservations.length})
          </h3>
          <div className="mt-3 space-y-2">
            {activeReservations.length === 0 ? (
              <p className="text-sm text-slate-500">
                No active candidate bed holds.
              </p>
            ) : (
              activeReservations.map((res) => {
                const st = studentById.get(res.studentId);
                const bd = beds.find((b) => b.id === res.bedId);
                return (
                  <div
                    key={res.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-amber-950">
                        {st?.fullName ?? res.studentId} · Bed{' '}
                        {bd?.bedCode ?? res.bedId}
                      </p>
                      <p className="text-amber-800">
                        Expires: {new Date(res.expiresAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () =>
                            admissionsApi
                              .releaseReservation(res.id)
                              .then(() => undefined),
                          'Released temporary bed reservation.'
                        )
                      }
                      className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
                    >
                      Release Hold
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
