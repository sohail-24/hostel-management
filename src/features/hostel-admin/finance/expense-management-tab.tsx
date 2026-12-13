import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  FolderPlus,
  Paperclip,
  PauseCircle,
  PlayCircle,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DashboardStatCard } from '../components/dashboard-cards';
import {
  formatPaise,
  rupeesInputToPaise,
  type ExpenseAttachmentDto,
  type ExpenseCategoryDto,
  type ExpensePaymentDto,
  type ExpensePaymentStatus,
  type FinancialAccountDto,
  type HostelBillingApiClient,
  type HostelExpenseDto,
  type PendingRecurringOccurrenceDto,
  type RecurringExpenseScheduleDto,
  type RecurringFrequency,
} from '@/lib/hostel-billing-api';

interface ExpenseManagementTabProps {
  api: HostelBillingApiClient;
  categories: ExpenseCategoryDto[];
  accounts: FinancialAccountDto[];
  expenses: HostelExpenseDto[];
  schedules: RecurringExpenseScheduleDto[];
  pendingOccurrences: PendingRecurringOccurrenceDto[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

type AddExpenseFrequency =
  | 'ONE_TIME'
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'YEARLY';
type OneTimePayMode = 'UNPAID' | 'PARTIAL' | 'PAID';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const todayIso = () => new Date().toISOString().slice(0, 10);

export function ExpenseManagementTab({
  api,
  categories,
  accounts,
  expenses,
  schedules,
  pendingOccurrences,
  onRefresh,
  onError,
  onSuccess,
}: ExpenseManagementTabProps) {
  const [busy, setBusy] = useState(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [confirmingOcc, setConfirmingOcc] =
    useState<PendingRecurringOccurrenceDto | null>(null);
  const [decidingOcc, setDecidingOcc] =
    useState<PendingRecurringOccurrenceDto | null>(null);
  const [editingSchedule, setEditingSchedule] =
    useState<RecurringExpenseScheduleDto | null>(null);
  const [cancellingSchedule, setCancellingSchedule] =
    useState<RecurringExpenseScheduleDto | null>(null);

  // Add Expense Dialog state
  const [expName, setExpName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<AddExpenseFrequency>('ONE_TIME');
  const [amountRupees, setAmountRupees] = useState('');
  const [startDate, setStartDate] = useState(todayIso());
  const [repeatUntil, setRepeatUntil] = useState('');
  const [intervalCount, setIntervalCount] = useState('1');
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [dayOfMonth, setDayOfMonth] = useState(() =>
    String(new Date().getUTCDate())
  );
  const [yearlyMonth, setYearlyMonth] = useState(() =>
    String(new Date().getUTCMonth() + 1)
  );
  const [yearlyDay, setYearlyDay] = useState(() =>
    String(new Date().getUTCDate())
  );
  const [payMode, setPayMode] = useState<OneTimePayMode>('UNPAID');
  const [partialPaidRupees, setPartialPaidRupees] = useState('');
  const [accountId, setAccountId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  // Category Management state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Confirm Occurrence modal state (simplified for non-technical Hostel Admins)
  const [occActualRupees, setOccActualRupees] = useState('');
  const [occDate, setOccDate] = useState(todayIso());
  const [occPayStatus, setOccPayStatus] = useState<'PAID' | 'UNPAID'>('PAID');
  const [occPayMethod, setOccPayMethod] = useState<
    'CASH' | 'BANK_TRANSFER' | 'UPI'
  >('CASH');
  const [occAccountId, setOccAccountId] = useState('');
  const [occNotes, setOccNotes] = useState('');

  // Dismiss / Postpone modal state
  const [decideAction, setDecideAction] = useState<'POSTPONE' | 'DISMISS'>(
    'POSTPONE'
  );
  const [postponeDate, setPostponeDate] = useState(todayIso());
  const [decideReason, setDecideReason] = useState('');

  // Edit Future Schedule modal state
  const [editSchName, setEditSchName] = useState('');
  const [editSchCatId, setEditSchCatId] = useState('');
  const [editSchRupees, setEditSchRupees] = useState('');
  const [editSchEndDate, setEditSchEndDate] = useState('');
  const [editSchVendor, setEditSchVendor] = useState('');
  const [editSchNotes, setEditSchNotes] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [filterCatId, setFilterCatId] = useState('');
  const [filterStatus, setFilterStatus] = useState<ExpensePaymentStatus | ''>('');

  // Expense Detail drawer
  const [detailExpense, setDetailExpense] = useState<HostelExpenseDto | null>(
    null
  );
  const [detailPayments, setDetailPayments] = useState<ExpensePaymentDto[]>([]);
  const [detailAttachments, setDetailAttachments] = useState<
    ExpenseAttachmentDto[]
  >([]);
  const [payMoreRupees, setPayMoreRupees] = useState('');
  const [payMoreAccountId, setPayMoreAccountId] = useState('');
  const [payMoreRef, setPayMoreRef] = useState('');
  const [reverseReason, setReverseReason] = useState('');

  const activeCategories = categories.filter((c) => c.isActive);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  // Overview aggregates (pending occurrences are NEVER included!)
  const activeExpenses = expenses.filter((e) => !e.isReversed);
  const totalIncurredPaise = activeExpenses.reduce(
    (s, e) => s + e.totalAmountPaise,
    0
  );
  const totalPaidPaise = activeExpenses.reduce(
    (s, e) => s + e.paidAmountPaise,
    0
  );
  const totalUnpaidPaise = activeExpenses.reduce(
    (s, e) => s + e.remainingAmountPaise,
    0
  );
  const activeSchedulesCount = schedules.filter(
    (s) => s.status === 'ACTIVE'
  ).length;

  const filteredExpenses = expenses.filter((exp) => {
    if (filterCatId && exp.categoryId !== filterCatId) return false;
    if (filterStatus && exp.paymentStatus !== filterStatus) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        exp.title.toLowerCase().includes(q) ||
        exp.expenseNumber.toLowerCase().includes(q) ||
        (exp.vendorName ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const buildRecurrenceSummary = (): string => {
    if (frequency === 'ONE_TIME') return '';
    const n = Math.max(1, Number(intervalCount) || 1);
    const until = repeatUntil ? ` until ${repeatUntil}` : ' with no end date';
    if (frequency === 'DAILY') {
      return `Creates a Daily schedule (every ${n} day${n > 1 ? 's' : ''}) starting ${startDate}${until}.`;
    }
    if (frequency === 'WEEKLY') {
      const dayLabel = WEEKDAYS[Number(dayOfWeek)] ?? 'Monday';
      return `Creates a Weekly schedule (every ${n} week${n > 1 ? 's' : ''} on ${dayLabel}) starting ${startDate}${until}.`;
    }
    if (frequency === 'MONTHLY') {
      return `Creates a Monthly schedule (every ${n} month${n > 1 ? 's' : ''} on day ${dayOfMonth}, safely clamped for shorter months) starting ${startDate}${until}.`;
    }
    const mLabel = MONTHS[(Number(yearlyMonth) || 1) - 1] ?? 'January';
    return `Creates a Yearly schedule (every ${n} year${n > 1 ? 's' : ''} on ${mLabel} ${yearlyDay}, safely handling Feb 29) starting ${startDate}${until}.`;
  };

  const resetAddForm = () => {
    setExpName('');
    setAmountRupees('');
    setFrequency('ONE_TIME');
    setStartDate(todayIso());
    setRepeatUntil('');
    setIntervalCount('1');
    setPayMode('UNPAID');
    setPartialPaidRupees('');
    setAccountId('');
    setVendorName('');
    setReferenceCode('');
    setNotes('');
    setReceiptFile(null);
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesInputToPaise(amountRupees);
    if (amountPaise <= 0) {
      onError('Amount must be greater than ₹0.');
      return;
    }
    if (!categoryId) {
      onError('Select an expense category.');
      return;
    }

    if (frequency === 'ONE_TIME') {
      let paidPaise = 0;
      if (payMode === 'PAID') paidPaise = amountPaise;
      if (payMode === 'PARTIAL') {
        paidPaise = rupeesInputToPaise(partialPaidRupees);
        if (paidPaise <= 0 || paidPaise >= amountPaise) {
          onError(
            'Partial paid amount must be greater than ₹0 and less than total amount.'
          );
          return;
        }
      }
      if (paidPaise > 0 && !accountId) {
        onError('Select the Cash, Bank, or UPI account used for payment.');
        return;
      }
      setBusy(true);
      try {
        const created = await api.createExpense({
          categoryId,
          title: expName.trim(),
          vendorName: vendorName.trim() || null,
          expenseDate: startDate,
          totalAmountPaise: amountPaise,
          paidAmountPaise: paidPaise,
          accountId: paidPaise > 0 ? accountId : null,
          referenceCode: referenceCode.trim() || null,
          notes: notes.trim() || null,
        });
        if (receiptFile) {
          await api.uploadExpenseAttachment(created.expense.id, receiptFile);
        }
        resetAddForm();
        setShowAddModal(false);
        await onRefresh();
        onSuccess(`One-time expense ${created.expense.expenseNumber} recorded.`);
      } catch (err) {
        onError(
          err instanceof Error ? err.message : 'Failed to record expense.'
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    // Recurring schedule creation (NEVER auto-creates a paid expense!)
    if (repeatUntil && repeatUntil < startDate) {
      onError('Repeat until date cannot be earlier than start date.');
      return;
    }
    setBusy(true);
    try {
      await api.createRecurringSchedule({
        categoryId,
        scheduleName: expName.trim(),
        expectedAmountPaise: amountPaise,
        frequency: frequency as RecurringFrequency,
        intervalCount: Math.max(1, Number(intervalCount) || 1),
        dayOfWeek: frequency === 'WEEKLY' ? Number(dayOfWeek) : null,
        dayOfMonth: frequency === 'MONTHLY' ? Number(dayOfMonth) : null,
        yearlyMonth: frequency === 'YEARLY' ? Number(yearlyMonth) : null,
        yearlyDay: frequency === 'YEARLY' ? Number(yearlyDay) : null,
        startDate,
        endDate: repeatUntil || null,
        vendorName: vendorName.trim() || null,
        defaultAccountId: accountId || null,
        notes: notes.trim() || null,
      });
      resetAddForm();
      setShowAddModal(false);
      await onRefresh();
      onSuccess(
        'Recurring expense schedule created. Due occurrences will appear in Pending Confirmations for your approval.'
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to create recurring schedule.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openConfirmModal = (occ: PendingRecurringOccurrenceDto) => {
    setConfirmingOcc(occ);
    setOccActualRupees((occ.expectedAmountPaise / 100).toFixed(2));
    setOccDate(todayIso());
    setOccPayStatus('PAID');
    setOccPayMethod('CASH');
    setOccAccountId('');
    setOccNotes('');
  };

  const handleConfirmOccurrence = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmingOcc || busy) return;
    const actualPaise = rupeesInputToPaise(occActualRupees);
    if (actualPaise <= 0) {
      onError('Actual bill amount must be greater than ₹0.');
      return;
    }
    const isPaid = occPayStatus === 'PAID';
    const paidPaise = isPaid ? actualPaise : 0;
    if (isPaid && occPayMethod !== 'CASH' && !occAccountId) {
      onError(
        occPayMethod === 'UPI'
          ? 'Please select a UPI account.'
          : 'Please select a Bank account.'
      );
      return;
    }
    setBusy(true);
    try {
      await api.confirmPendingRecurringOccurrence(confirmingOcc.id, {
          actualAmountPaise: actualPaise,
          expenseDate: occDate,
          paidAmountPaise: paidPaise,
          paymentMethod: isPaid ? occPayMethod : undefined,
          accountId:
            isPaid && occPayMethod !== 'CASH' ? occAccountId : undefined,
          notes: occNotes.trim() || null,
        }
      );
      setConfirmingOcc(null);
      await onRefresh();
      onSuccess(
        `Expense recorded (${formatPaise(actualPaise)} · ${isPaid ? 'Paid' : 'Unpaid'}).`
      );
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to confirm expense.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openDecideModal = (occ: PendingRecurringOccurrenceDto) => {
    setDecidingOcc(occ);
    setDecideAction('POSTPONE');
    setPostponeDate(occ.occurrenceDate);
    setDecideReason('');
  };

  const handleDecideOccurrence = async (e: FormEvent) => {
    e.preventDefault();
    if (!decidingOcc) return;
    if (decideReason.trim().length < 3) {
      onError('Provide a clear reason (at least 3 characters).');
      return;
    }
    setBusy(true);
    try {
      await api.decidePendingRecurringOccurrence(decidingOcc.id, {
        action: decideAction,
        postponedToDate: decideAction === 'POSTPONE' ? postponeDate : null,
        reason: decideReason.trim(),
      });
      setDecidingOcc(null);
      await onRefresh();
      onSuccess(
        decideAction === 'POSTPONE'
          ? 'Occurrence postponed without creating an expense.'
          : 'Occurrence dismissed without creating an expense.'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (newCategoryName.trim().length < 2) {
      onError('Category name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createExpenseCategory(newCategoryName.trim());
      setNewCategoryName('');
      setCategoryId(res.category.id);
      await onRefresh();
      onSuccess(`Custom category "${res.category.name}" created.`);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to create category.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategoryEdit = async (catId: string) => {
    if (editingCatName.trim().length < 2) {
      onError('Category name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      await api.updateExpenseCategory(catId, { name: editingCatName.trim() });
      setEditingCatId(null);
      await onRefresh();
      onSuccess('Custom category updated.');
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to update category.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditScheduleModal = (sch: RecurringExpenseScheduleDto) => {
    setEditingSchedule(sch);
    setEditSchName(sch.scheduleName);
    setEditSchCatId(sch.categoryId);
    setEditSchRupees((sch.expectedAmountPaise / 100).toFixed(2));
    setEditSchEndDate(sch.endDate ?? '');
    setEditSchVendor(sch.vendorName ?? '');
    setEditSchNotes(sch.notes ?? '');
  };

  const handleUpdateSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    const expectedPaise = rupeesInputToPaise(editSchRupees);
    if (expectedPaise <= 0) {
      onError('Expected amount must be greater than ₹0.');
      return;
    }
    setBusy(true);
    try {
      await api.updateRecurringSchedule(editingSchedule.id, {
        scheduleName: editSchName.trim(),
        categoryId: editSchCatId,
        expectedAmountPaise: expectedPaise,
        endDate: editSchEndDate || null,
        vendorName: editSchVendor.trim() || null,
        notes: editSchNotes.trim() || null,
      });
      setEditingSchedule(null);
      await onRefresh();
      onSuccess('Future recurring schedule updated.');
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to update schedule.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openExpenseDetail = async (expenseId: string) => {
    try {
      const res = await api.getExpenseDetail(expenseId);
      setDetailExpense(res.expense);
      setDetailPayments(res.payments);
      setDetailAttachments(res.attachments);
      setPayMoreRupees(
        res.expense.remainingAmountPaise > 0
          ? (res.expense.remainingAmountPaise / 100).toFixed(2)
          : ''
      );
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to load expense details.'
      );
    }
  };

  const handlePayExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailExpense) return;
    const paise = rupeesInputToPaise(payMoreRupees);
    if (paise <= 0 || paise > detailExpense.remainingAmountPaise) {
      onError('Payment must be between ₹0.01 and the remaining unpaid amount.');
      return;
    }
    if (!payMoreAccountId) {
      onError('Select a payment account.');
      return;
    }
    setBusy(true);
    try {
      await api.recordExpensePayment(detailExpense.id, {
        accountId: payMoreAccountId,
        amountPaise: paise,
        paymentDate: todayIso(),
        referenceCode: payMoreRef.trim() || null,
      });
      setPayMoreRef('');
      await onRefresh();
      await openExpenseDetail(detailExpense.id);
      onSuccess('Expense payment recorded and account debited.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Payment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReverseExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailExpense) return;
    if (reverseReason.trim().length < 3) {
      onError('Enter a clear reason for reversing this expense.');
      return;
    }
    setBusy(true);
    try {
      await api.reverseExpense(detailExpense.id, {
        reason: reverseReason.trim(),
      });
      setReverseReason('');
      await onRefresh();
      await openExpenseDetail(detailExpense.id);
      onSuccess('Expense reversed and linked account payments credited back.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Expense Overview Action Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm">
            <Receipt className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Expense Management &amp; Recurring Confirmations
            </h3>
            <p className="text-xs text-slate-500">
              Pending recurring reminders require explicit confirmation before
              recording an expense or debiting any account.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowCategoriesModal(true)}
            className="min-h-[40px] rounded-xl px-3.5 text-xs font-semibold"
          >
            <FolderPlus className="mr-1.5 h-4 w-4" />
            Manage Categories
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (!categoryId && activeCategories[0]) {
                setCategoryId(activeCategories[0].id);
              }
              setShowAddModal(true);
            }}
            className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        <DashboardStatCard
          title="Total Incurred"
          value={formatPaise(totalIncurredPaise)}
          helperText={`${expenses.length} recorded expenses`}
          icon={Receipt}
          tone="rose"
        />
        <DashboardStatCard
          title="Paid Expenses"
          value={formatPaise(totalPaidPaise)}
          helperText="Settled via Cash/Bank/UPI"
          icon={CheckCircle2}
          tone="emerald"
        />
        <DashboardStatCard
          title="Unpaid Balance"
          value={formatPaise(totalUnpaidPaise)}
          helperText="Outstanding payables"
          icon={AlertCircle}
          tone="amber"
        />
        <DashboardStatCard
          title="Pending Confirmations"
          value={pendingOccurrences.length}
          helperText="Excluded from P&L until confirmed"
          icon={BellRing}
          tone="blue"
        />
        <DashboardStatCard
          title="Active Schedules"
          value={activeSchedulesCount}
          helperText={`${schedules.length} total schedules`}
          icon={CalendarClock}
          tone="purple"
        />
      </div>

      {/* Pending Recurring Confirmations */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h4 className="text-sm sm:text-base font-bold text-slate-900">
              Pending Recurring Confirmations ({pendingOccurrences.length})
            </h4>
            <p className="text-xs text-slate-600">
              Confirm actual bill amount and payment details, or
              postpone/dismiss with a reason.
            </p>
          </div>
        </div>

        {pendingOccurrences.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No pending recurring expense confirmations right now.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {pendingOccurrences.map((occ) => (
              <div
                key={occ.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-indigo-200 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {occ.scheduleName}
                      </span>
                      <Badge className="border-indigo-200 bg-indigo-50 text-indigo-700">
                        {occ.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {occ.categoryName} · {occ.frequency} · Due:{' '}
                      {occ.postponedToDate ?? occ.occurrenceDate}
                    </p>
                    {occ.vendorName && (
                      <p className="text-[11px] text-slate-500">
                        Vendor: {occ.vendorName}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400">Expected</span>
                    <p className="text-sm font-bold text-slate-900">
                      {formatPaise(occ.expectedAmountPaise)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openConfirmModal(occ)}
                  >
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                    Confirm &amp; Record
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openDecideModal(occ)}
                  >
                    Postpone / Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expense List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h4 className="text-sm sm:text-base font-bold text-slate-900">
            Recorded Expenses ({filteredExpenses.length})
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial min-w-[180px]">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, vendor, #..."
                className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white pr-3 pl-9 text-xs sm:text-sm"
              />
            </div>
            <select
              value={filterCatId}
              onChange={(e) => setFilterCatId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) =>
                setFilterStatus(e.target.value as ExpensePaymentStatus | '')
              }
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="">All statuses</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="REVERSED">Reversed</option>
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2">Expense</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Actual</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No operating expenses recorded yet. Click &ldquo;Add
                    Expense&rdquo; to record one.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const cat = categoryMap.get(exp.categoryId);
                  return (
                    <tr key={exp.id}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">
                          {exp.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {exp.expenseNumber}
                          {exp.vendorName ? ` · ${exp.vendorName}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {cat?.name ?? exp.categoryName ?? exp.categoryId}
                      </td>
                      <td className="px-3 py-2">
                        <Badge className="border-slate-200 bg-slate-50 text-slate-700">
                          {exp.recurringScheduleId ? 'Recurring' : 'One-time'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                        {exp.expenseDate}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatPaise(exp.totalAmountPaise)}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-700">
                        {formatPaise(exp.paidAmountPaise)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          className={
                            exp.paymentStatus === 'PAID'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : exp.paymentStatus === 'REVERSED'
                                ? 'border-slate-200 bg-slate-100 text-slate-600'
                                : exp.paymentStatus === 'PARTIALLY_PAID'
                                  ? 'border-sky-200 bg-sky-50 text-sky-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-700'
                          }
                        >
                          {exp.paymentStatus}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => void openExpenseDetail(exp.id)}
                          className="font-medium text-indigo-700 underline hover:text-indigo-900"
                        >
                          View / Pay
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Expense Detail Drawer */}
        {detailExpense && (
          <div className="mt-4 space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h5 className="text-sm font-semibold text-slate-900">
                  {detailExpense.expenseNumber} — {detailExpense.title}
                </h5>
                <p className="text-xs text-slate-600">
                  Total: {formatPaise(detailExpense.totalAmountPaise)} · Paid:{' '}
                  {formatPaise(detailExpense.paidAmountPaise)} · Remaining:{' '}
                  {formatPaise(detailExpense.remainingAmountPaise)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setDetailExpense(null)}
              >
                Close
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {!detailExpense.isReversed &&
                detailExpense.remainingAmountPaise > 0 && (
                  <form
                    onSubmit={handlePayExpense}
                    className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <h6 className="text-xs font-semibold text-slate-800">
                      Record Partial or Full Payment
                    </h6>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        required
                        value={payMoreAccountId}
                        onChange={(e) => setPayMoreAccountId(e.target.value)}
                        className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                      >
                        <option value="">Account...</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.accountName} (
                            {formatPaise(a.currentBalancePaise)})
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={payMoreRupees}
                        onChange={(e) => setPayMoreRupees(e.target.value)}
                        placeholder="Amount ₹"
                        className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                      />
                    </div>
                    <input
                      value={payMoreRef}
                      onChange={(e) => setPayMoreRef(e.target.value)}
                      placeholder="Reference code (optional)"
                      className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs"
                    />
                    <Button type="submit" size="sm" disabled={busy}>
                      Record Payment
                    </Button>
                  </form>
                )}

              {!detailExpense.isReversed && (
                <form
                  onSubmit={handleReverseExpense}
                  className="space-y-2 rounded-lg border border-rose-200 bg-white p-3"
                >
                  <h6 className="flex items-center gap-1 text-xs font-semibold text-rose-800">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reverse Expense (Audit-Safe)
                  </h6>
                  <input
                    required
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    placeholder="Reason for reversal (required)"
                    className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="border-rose-300 text-rose-700 hover:bg-rose-50"
                    disabled={busy}
                  >
                    Reverse Expense
                  </Button>
                </form>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <h6 className="text-xs font-semibold text-slate-800">
                  Payment History ({detailPayments.length})
                </h6>
                <ul className="mt-2 space-y-1 text-xs">
                  {detailPayments.length === 0 ? (
                    <li className="text-slate-500">No payments recorded yet.</li>
                  ) : (
                    detailPayments.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between border-b border-slate-100 py-1"
                      >
                        <span>
                          {p.paymentDate} ·{' '}
                          {accountMap.get(p.accountId)?.accountName ??
                            p.accountId}
                        </span>
                        <span className="font-semibold">
                          {formatPaise(p.amountPaise)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <h6 className="text-xs font-semibold text-slate-800">
                    Receipts &amp; Bills ({detailAttachments.length})
                  </h6>
                  <label className="cursor-pointer text-xs font-medium text-indigo-700 underline">
                    + Upload Receipt
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void api
                          .uploadExpenseAttachment(detailExpense.id, file)
                          .then(() => openExpenseDetail(detailExpense.id))
                          .then(() => onSuccess('Receipt uploaded.'))
                          .catch((err) =>
                            onError(
                              err instanceof Error
                                ? err.message
                                : 'Upload failed.'
                            )
                          );
                      }}
                    />
                  </label>
                </div>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {detailAttachments.length === 0 ? (
                    <li className="text-slate-500">No receipts attached.</li>
                  ) : (
                    detailAttachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 border-b border-slate-100 py-1"
                      >
                        <span className="truncate text-slate-700">
                          {att.originalFilename}
                        </span>
                        <div className="flex items-center gap-2">
                          <a
                            href={api.getAttachmentDownloadUrl(att.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-700 underline"
                          >
                            <Download className="h-3 w-3" />
                            View
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              void api
                                .deleteExpenseAttachment(att.id)
                                .then(() => openExpenseDetail(detailExpense.id))
                                .then(() => onSuccess('Attachment deleted.'))
                            }
                            className="text-rose-600 hover:text-rose-800"
                            title="Remove attachment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Recurring Schedules */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-indigo-600" />
          <h4 className="text-sm font-semibold text-slate-900">
            Recurring Expense Schedules ({schedules.length})
          </h4>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Schedules generate pending reminders on their due dates. Cancelling or
          pausing preserves all historical expenses.
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2">Schedule</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Frequency</th>
                <th className="px-3 py-2 text-right">Expected</th>
                <th className="px-3 py-2">Next Due</th>
                <th className="px-3 py-2">End Date</th>
                <th className="px-3 py-2">Last Confirmed</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schedules.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No recurring schedules yet. Use &ldquo;Add Expense&rdquo;
                    and pick Daily, Weekly, Monthly, or Yearly.
                  </td>
                </tr>
              ) : (
                schedules.map((sch) => (
                  <tr key={sch.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {sch.scheduleName}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {sch.categoryName ??
                        categoryMap.get(sch.categoryId)?.name ??
                        '—'}
                    </td>
                    <td className="px-3 py-2">
                      {sch.frequency}
                      {sch.intervalCount > 1 ? ` (×${sch.intervalCount})` : ''}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatPaise(sch.expectedAmountPaise)}
                    </td>
                    <td className="px-3 py-2">{sch.nextExpectedDate}</td>
                    <td className="px-3 py-2 text-slate-500">
                      {sch.endDate ?? 'No end date'}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {sch.lastConfirmedDate ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        className={
                          sch.status === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : sch.status === 'PAUSED'
                              ? 'border-amber-200 bg-amber-50 text-amber-700'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                        }
                      >
                        {sch.status}
                      </Badge>
                    </td>
                    <td className="flex flex-wrap gap-2 px-3 py-2">
                      {(sch.status === 'ACTIVE' || sch.status === 'PAUSED') && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditScheduleModal(sch)}
                            className="inline-flex items-center gap-1 text-indigo-700 underline"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void api
                                .updateRecurringScheduleStatus(
                                  sch.id,
                                  sch.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'
                                )
                                .then(onRefresh)
                            }
                            className="inline-flex items-center gap-1 text-amber-700 underline"
                          >
                            {sch.status === 'ACTIVE' ? (
                              <>
                                <PauseCircle className="h-3 w-3" /> Pause
                              </>
                            ) : (
                              <>
                                <PlayCircle className="h-3 w-3" /> Resume
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancellingSchedule(sch)}
                            className="inline-flex items-center gap-1 text-rose-700 underline"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancel
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: Clean, Spacious Add Expense Dialog */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-indigo-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {frequency === 'ONE_TIME'
                      ? 'Record One-Time Expense'
                      : 'Create Recurring Expense Schedule'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {frequency === 'ONE_TIME'
                      ? 'Records an actual expense immediately.'
                      : 'Creates a schedule that alerts you for confirmation when due.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Expense Name *
                  </label>
                  <input
                    required
                    value={expName}
                    onChange={(e) => setExpName(e.target.value)}
                    placeholder="e.g. Monthly Electricity Bill"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">
                      Category *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowCategoriesModal(true)}
                      className="text-[11px] font-medium text-indigo-700 underline"
                    >
                      + Custom Category
                    </button>
                  </div>
                  <select
                    required
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Select category...</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Frequency *
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) =>
                      setFrequency(e.target.value as AddExpenseFrequency)
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="ONE_TIME">One-time</option>
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="YEARLY">Yearly</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {frequency === 'ONE_TIME'
                      ? 'Amount (₹) *'
                      : 'Expected Amount (₹) *'}
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    placeholder="0.00"
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {frequency === 'ONE_TIME'
                      ? 'Expense Date *'
                      : 'Start Date *'}
                  </label>
                  <input
                    required
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              {/* Conditional Recurrence Controls */}
              {frequency !== 'ONE_TIME' ? (
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Repeat Every
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="365"
                        value={intervalCount}
                        onChange={(e) => setIntervalCount(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      />
                    </div>
                    {frequency === 'WEEKLY' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Day of Week
                        </label>
                        <select
                          value={dayOfWeek}
                          onChange={(e) => setDayOfWeek(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          {WEEKDAYS.map((w, idx) => (
                            <option key={w} value={idx}>
                              {w}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {frequency === 'MONTHLY' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Day of Month (1–31)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={dayOfMonth}
                          onChange={(e) => setDayOfMonth(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        />
                      </div>
                    )}
                    {frequency === 'YEARLY' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-700">
                            Month
                          </label>
                          <select
                            value={yearlyMonth}
                            onChange={(e) => setYearlyMonth(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                          >
                            {MONTHS.map((m, idx) => (
                              <option key={m} value={idx + 1}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-700">
                            Day
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="31"
                            value={yearlyDay}
                            onChange={(e) => setYearlyDay(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                          />
                        </div>
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Repeat Until (Optional)
                      </label>
                      <input
                        type="date"
                        min={startDate}
                        value={repeatUntil}
                        onChange={(e) => setRepeatUntil(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                      />
                    </div>
                  </div>
                  <p className="rounded-lg bg-white/80 px-3 py-2 text-xs text-indigo-900">
                    {buildRecurrenceSummary()} Pending reminders will require
                    your confirmation before any expense is recorded or account
                    debited.
                  </p>
                </div>
              ) : (
                /* Conditional One-Time Payment Controls */
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Payment Status
                      </label>
                      <select
                        value={payMode}
                        onChange={(e) =>
                          setPayMode(e.target.value as OneTimePayMode)
                        }
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                      >
                        <option value="UNPAID">Unpaid (Pay Later)</option>
                        <option value="PARTIAL">Partially Paid</option>
                        <option value="PAID">Paid in Full</option>
                      </select>
                    </div>
                    {payMode === 'PARTIAL' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Paid Now (₹) *
                        </label>
                        <input
                          required
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={partialPaidRupees}
                          onChange={(e) => setPartialPaidRupees(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        />
                      </div>
                    )}
                    {payMode !== 'UNPAID' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          Payment Account *
                        </label>
                        <select
                          required
                          value={accountId}
                          onChange={(e) => setAccountId(e.target.value)}
                          className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                        >
                          <option value="">Select account...</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.accountName} (
                              {formatPaise(a.currentBalancePaise)})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Vendor / Payee (Optional)
                  </label>
                  <input
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    placeholder="e.g. BESCOM / Fresh Mart"
                    className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                {frequency === 'ONE_TIME' ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Invoice / Receipt Reference (Optional)
                    </label>
                    <input
                      value={referenceCode}
                      onChange={(e) => setReferenceCode(e.target.value)}
                      placeholder="Bill # or UTR"
                      className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Preferred Account (Optional)
                    </label>
                    <select
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="">Choose when confirming...</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.accountName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Notes (Optional)
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Additional notes..."
                    className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                  />
                </div>
                {frequency === 'ONE_TIME' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Receipt Attachment (Optional)
                    </label>
                    <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 text-xs text-slate-600 hover:bg-slate-50">
                      <Paperclip className="h-3.5 w-3.5" />
                      <span className="truncate">
                        {receiptFile
                          ? receiptFile.name
                          : 'Attach JPG / PNG / PDF'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        className="hidden"
                        onChange={(e) =>
                          setReceiptFile(e.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {frequency === 'ONE_TIME'
                    ? 'Save One-Time Expense'
                    : 'Create Recurring Schedule'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Category Management */}
      {showCategoriesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Manage Expense Categories
              </h3>
              <button
                type="button"
                onClick={() => setShowCategoriesModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="mt-3 flex gap-2">
              <input
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New custom category name..."
                className="h-9 flex-1 rounded-lg border border-slate-300 px-3 text-xs"
              />
              <Button type="submit" size="sm" disabled={busy}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add
              </Button>
            </form>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  {editingCatId === cat.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        value={editingCatName}
                        onChange={(e) => setEditingCatName(e.target.value)}
                        className="h-8 flex-1 rounded border border-slate-300 px-2 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveCategoryEdit(cat.id)}
                      >
                        Save
                      </Button>
                      <button
                        type="button"
                        onClick={() => setEditingCatId(null)}
                        className="text-slate-500 underline"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            cat.isActive
                              ? 'font-medium text-slate-900'
                              : 'text-slate-400 line-through'
                          }
                        >
                          {cat.name}
                        </span>
                        <Badge className="border-slate-200 bg-slate-50 text-slate-600">
                          {cat.isSystem ? 'Default' : 'Custom'}
                        </Badge>
                      </div>
                      {!cat.isSystem && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id);
                              setEditingCatName(cat.name);
                            }}
                            className="text-indigo-700 underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void api
                                .updateExpenseCategory(cat.id, {
                                  isActive: !cat.isActive,
                                })
                                .then(onRefresh)
                                .catch((err) =>
                                  onError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Update failed.'
                                  )
                                )
                            }
                            className="text-amber-700 underline"
                          >
                            {cat.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void api
                                .deleteExpenseCategory(cat.id)
                                .then(onRefresh)
                                .then(() => onSuccess('Category deleted.'))
                                .catch((err) =>
                                  onError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Cannot delete referenced category.'
                                  )
                                )
                            }
                            className="text-rose-700 underline"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Simplified Confirm Pending Recurring Expense */}
      {confirmingOcc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirm Expense
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  {confirmingOcc.scheduleName} · Due{' '}
                  {confirmingOcc.occurrenceDate}
                </p>
                <p className="mt-1 inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">
                  Expected Amount: {formatPaise(confirmingOcc.expectedAmountPaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmingOcc(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmOccurrence} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Actual Bill Amount (₹) *
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={occActualRupees}
                    onChange={(e) => setOccActualRupees(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Expense Date *
                  </label>
                  <input
                    required
                    type="date"
                    value={occDate}
                    onChange={(e) => setOccDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Payment Status
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOccPayStatus('PAID')}
                    className={`h-10 rounded-lg border text-sm font-medium transition-colors ${
                      occPayStatus === 'PAID'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => setOccPayStatus('UNPAID')}
                    className={`h-10 rounded-lg border text-sm font-medium transition-colors ${
                      occPayStatus === 'UNPAID'
                        ? 'border-amber-600 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Unpaid
                  </button>
                </div>
              </div>

              {occPayStatus === 'PAID' && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      How was this paid?
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'CASH', label: 'Cash' },
                          { id: 'BANK_TRANSFER', label: 'Bank' },
                          { id: 'UPI', label: 'UPI' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setOccPayMethod(m.id);
                            setOccAccountId('');
                          }}
                          className={`h-9 rounded-lg border text-xs font-medium transition-colors ${
                            occPayMethod === m.id
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {occPayMethod === 'CASH' && (
                    <p className="text-xs text-slate-600">
                      Paid in Cash — recorded automatically against your
                      hostel&apos;s Cash balance.
                    </p>
                  )}

                  {occPayMethod === 'BANK_TRANSFER' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Select Bank Account *
                      </label>
                      <select
                        required
                        value={occAccountId}
                        onChange={(e) => setOccAccountId(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      >
                        <option value="">Choose bank account...</option>
                        {accounts
                          .filter((a) => a.accountType === 'BANK' && a.isActive)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.accountName} (
                              {formatPaise(a.currentBalancePaise)})
                            </option>
                          ))}
                      </select>
                    </div>
                  )}

                  {occPayMethod === 'UPI' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Select UPI Account *
                      </label>
                      <select
                        required
                        value={occAccountId}
                        onChange={(e) => setOccAccountId(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                      >
                        <option value="">Choose UPI account...</option>
                        {accounts
                          .filter((a) => a.accountType === 'UPI' && a.isActive)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.accountName} (
                              {formatPaise(a.currentBalancePaise)})
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Notes (Optional)
                </label>
                <input
                  value={occNotes}
                  onChange={(e) => setOccNotes(e.target.value)}
                  placeholder="Optional note..."
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmingOcc(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? 'Recording...' : 'Confirm & Record'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Postpone / Dismiss Occurrence */}
      {decidingOcc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Postpone or Dismiss Occurrence
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {decidingOcc.scheduleName} ({decidingOcc.occurrenceDate}) — No
              expense will be created.
            </p>
            <form onSubmit={handleDecideOccurrence} className="mt-3 space-y-3">
              <select
                value={decideAction}
                onChange={(e) =>
                  setDecideAction(e.target.value as 'POSTPONE' | 'DISMISS')
                }
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
              >
                <option value="POSTPONE">Postpone to a later date</option>
                <option value="DISMISS">Dismiss this occurrence</option>
              </select>
              {decideAction === 'POSTPONE' && (
                <input
                  required
                  type="date"
                  min={decidingOcc.occurrenceDate}
                  value={postponeDate}
                  onChange={(e) => setPostponeDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                />
              )}
              <input
                required
                value={decideReason}
                onChange={(e) => setDecideReason(e.target.value)}
                placeholder="Reason (required, audited)"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDecidingOcc(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  Save Decision
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: Edit Future Schedule */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Edit Future Schedule
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Historical confirmed expenses remain unchanged.
            </p>
            <form onSubmit={handleUpdateSchedule} className="mt-3 space-y-3">
              <input
                required
                value={editSchName}
                onChange={(e) => setEditSchName(e.target.value)}
                placeholder="Schedule name"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
              <select
                required
                value={editSchCatId}
                onChange={(e) => setEditSchCatId(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={editSchRupees}
                  onChange={(e) => setEditSchRupees(e.target.value)}
                  placeholder="Expected ₹"
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <input
                  type="date"
                  min={editingSchedule.startDate}
                  value={editSchEndDate}
                  onChange={(e) => setEditSchEndDate(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 px-2 text-xs"
                />
              </div>
              <input
                value={editSchVendor}
                onChange={(e) => setEditSchVendor(e.target.value)}
                placeholder="Vendor (optional)"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
              <input
                value={editSchNotes}
                onChange={(e) => setEditSchNotes(e.target.value)}
                placeholder="Notes (optional)"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditingSchedule(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  Save Schedule
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: Confirm Schedule Cancellation */}
      {cancellingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Cancel Recurring Schedule?
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Are you sure you want to cancel &ldquo;
              {cancellingSchedule.scheduleName}&rdquo;? Historical confirmed
              expenses and payments will remain preserved.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCancellingSchedule(null)}
              >
                Keep Schedule
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-rose-300 text-rose-700 hover:bg-rose-50"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void api
                    .updateRecurringScheduleStatus(
                      cancellingSchedule.id,
                      'CANCELLED',
                      'Cancelled by Hostel Admin'
                    )
                    .then(() => {
                      setCancellingSchedule(null);
                      return onRefresh();
                    })
                    .then(() =>
                      onSuccess(
                        'Recurring schedule cancelled. Historical expenses preserved.'
                      )
                    )
                    .catch((err) =>
                      onError(
                        err instanceof Error ? err.message : 'Cancel failed.'
                      )
                    )
                    .finally(() => setBusy(false));
                }}
              >
                Confirm Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
