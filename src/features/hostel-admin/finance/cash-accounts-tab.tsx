import { useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  CheckCircle2,
  Landmark,
  Plus,
  Scale,
  Smartphone,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatPaise,
  rupeesInputToPaise,
  type AccountTransactionDto,
  type FinancialAccountDto,
  type FinancialAccountType,
  type HostelBillingApiClient,
} from '@/lib/hostel-billing-api';

interface CashAccountsTabProps {
  api: HostelBillingApiClient;
  accounts: FinancialAccountDto[];
  transactions: AccountTransactionDto[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export function CashAccountsTab({
  api,
  accounts,
  transactions,
  onRefresh,
  onError,
  onSuccess,
}: CashAccountsTabProps) {
  const [busy, setBusy] = useState(false);

  // Create account state
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<FinancialAccountType>('CASH');
  const [openingBalanceRupees, setOpeningBalanceRupees] = useState('0');
  const [accountNumberMasked, setAccountNumberMasked] = useState('');
  const [upiHandle, setUpiHandle] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  // Transfer state
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [transferAmountRupees, setTransferAmountRupees] = useState('');
  const [transferDate, setTransferDate] = useState(todayIso());
  const [transferRef, setTransferRef] = useState('');
  const [transferDesc, setTransferDesc] = useState('');

  // Reconcile state
  const [reconcileAccountId, setReconcileAccountId] = useState('');
  const [actualBalanceRupees, setActualBalanceRupees] = useState('');
  const [reconcileReason, setReconcileReason] = useState('');

  // Ledger filters
  const [filterAccountId, setFilterAccountId] = useState('');
  const [filterSourceType, setFilterSourceType] = useState('');

  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const filteredTx = transactions.filter((t) => {
    if (filterAccountId && t.accountId !== filterAccountId) return false;
    if (filterSourceType && t.sourceType !== filterSourceType) return false;
    return true;
  });

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    const openingPaise = rupeesInputToPaise(openingBalanceRupees || '0');
    if (openingPaise < 0) {
      onError('Enter a valid non-negative opening balance.');
      return;
    }
    setBusy(true);
    try {
      await api.createFinancialAccount({
        accountName: accountName.trim(),
        accountType,
        openingBalancePaise: openingPaise,
        accountNumberMasked: accountNumberMasked.trim() || null,
        upiHandle: upiHandle.trim() || null,
        isDefault,
      });
      setAccountName('');
      setOpeningBalanceRupees('0');
      setAccountNumberMasked('');
      setUpiHandle('');
      setIsDefault(false);
      await onRefresh();
      onSuccess('Financial account created.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesInputToPaise(transferAmountRupees);
    if (amountPaise <= 0) {
      onError('Transfer amount must be greater than ₹0.');
      return;
    }
    if (!fromAccountId || !toAccountId) {
      onError('Select both source and destination accounts.');
      return;
    }
    if (fromAccountId === toAccountId) {
      onError('Source and destination accounts must be different.');
      return;
    }
    setBusy(true);
    try {
      await api.transferBetweenAccounts({
        fromAccountId,
        toAccountId,
        amountPaise,
        transactionDate: transferDate,
        referenceCode: transferRef.trim() || null,
        description: transferDesc.trim() || undefined,
      });
      setTransferAmountRupees('');
      setTransferRef('');
      setTransferDesc('');
      await onRefresh();
      onSuccess(
        'Internal account transfer recorded. Excluded from P&L income and expenses.'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async (e: FormEvent) => {
    e.preventDefault();
    if (!reconcileAccountId) {
      onError('Select an account to reconcile.');
      return;
    }
    const actualPaise = rupeesInputToPaise(actualBalanceRupees);
    if (actualPaise < 0) {
      onError('Enter a valid actual balance (₹0 or greater).');
      return;
    }
    if (reconcileReason.trim().length < 3) {
      onError('Provide a reason for balance reconciliation.');
      return;
    }
    setBusy(true);
    try {
      await api.reconcileAccountBalance(reconcileAccountId, {
        actualBalancePaise: actualPaise,
        reason: reconcileReason.trim(),
      });
      setActualBalanceRupees('');
      setReconcileReason('');
      await onRefresh();
      onSuccess('Account balance reconciled and audited.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Account Cards */}
      <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs sm:text-sm text-slate-500">
            No Cash, Bank, or UPI accounts configured yet. Create your first
            account below.
          </div>
        ) : (
          accounts.map((acc) => {
            const cardStyle =
              acc.accountType === 'CASH'
                ? 'border-emerald-200 bg-emerald-50/60'
                : acc.accountType === 'BANK'
                  ? 'border-blue-200 bg-blue-50/60'
                  : 'border-cyan-200 bg-cyan-50/60';
            const iconBg =
              acc.accountType === 'CASH'
                ? 'from-emerald-500 to-green-600'
                : acc.accountType === 'BANK'
                  ? 'from-blue-500 to-indigo-600'
                  : 'from-cyan-500 to-sky-600';
            return (
              <div
                key={acc.id}
                className={`rounded-2xl border p-4 sm:p-5 shadow-xs ${cardStyle}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${iconBg} text-white shadow-sm`}
                    >
                      {acc.accountType === 'CASH' ? (
                        <Banknote className="h-5 w-5" aria-hidden="true" />
                      ) : acc.accountType === 'BANK' ? (
                        <Landmark className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Smartphone className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-slate-900 truncate">
                        {acc.accountName}
                      </h4>
                      <p className="text-[11px] text-slate-600 truncate">
                        {acc.accountType}
                        {acc.accountNumberMasked
                          ? ` · ${acc.accountNumberMasked}`
                          : ''}
                        {acc.upiHandle ? ` · ${acc.upiHandle}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 shrink-0">
                    {acc.isDefault && (
                      <Badge className="border-sky-200 bg-white text-sky-700">
                        Default
                      </Badge>
                    )}
                    <Badge
                      className={
                        acc.isActive
                          ? 'border-emerald-200 bg-white text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-600'
                      }
                    >
                      {acc.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                </div>
                <p className="mt-4 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {formatPaise(acc.currentBalancePaise)}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Opening balance: {formatPaise(acc.openingBalancePaise)}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Forms: Create Account, Internal Transfer, Reconciliation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <form
          onSubmit={handleCreateAccount}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs">
              <Plus className="h-4 w-4" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              Add Cash / Bank / UPI Account
            </h3>
          </div>
          <input
            required
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            placeholder="Account name (e.g. Main Hostel Cash)"
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={accountType}
              onChange={(e) =>
                setAccountType(e.target.value as FinancialAccountType)
              }
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="CASH">Cash</option>
              <option value="BANK">Bank</option>
              <option value="UPI">UPI</option>
            </select>
            <input
              type="number"
              min="0"
              step="0.01"
              value={openingBalanceRupees}
              onChange={(e) => setOpeningBalanceRupees(e.target.value)}
              placeholder="Opening ₹"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            />
          </div>
          {accountType === 'BANK' && (
            <input
              value={accountNumberMasked}
              onChange={(e) => setAccountNumberMasked(e.target.value)}
              placeholder="Masked A/C (e.g. XXXX-4812)"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            />
          )}
          {accountType === 'UPI' && (
            <input
              value={upiHandle}
              onChange={(e) => setUpiHandle(e.target.value)}
              placeholder="UPI handle (e.g. hostel@okaxis)"
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            />
          )}
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            Set as default account
          </label>
          <Button
            type="submit"
            size="sm"
            disabled={busy}
            className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
          >
            Create Account
          </Button>
        </form>

        <form
          onSubmit={handleTransfer}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-xs">
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Internal Money Transfer
              </h3>
              <p className="text-[11px] text-slate-500">
                Moves cash between accounts atomically. Excluded from P&amp;L.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              required
              value={fromAccountId}
              onChange={(e) => setFromAccountId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">From account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName} ({formatPaise(a.currentBalancePaise)})
                </option>
              ))}
            </select>
            <select
              required
              value={toAccountId}
              onChange={(e) => setToAccountId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">To account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={transferAmountRupees}
              onChange={(e) => setTransferAmountRupees(e.target.value)}
              placeholder="Amount ₹"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            />
            <input
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
            />
          </div>
          <input
            value={transferRef}
            onChange={(e) => setTransferRef(e.target.value)}
            placeholder="Reference / UTR (optional)"
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          />
          <input
            value={transferDesc}
            onChange={(e) => setTransferDesc(e.target.value)}
            placeholder="Note (e.g. Cash deposit to bank)"
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy}
            className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
          >
            Record Transfer
          </Button>
        </form>

        <form
          onSubmit={handleReconcile}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-xs">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Account Reconciliation
              </h3>
              <p className="text-[11px] text-slate-500">
                Adjust ledger to verified physical cash or bank balance.
              </p>
            </div>
          </div>
          <select
            required
            value={reconcileAccountId}
            onChange={(e) => setReconcileAccountId(e.target.value)}
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">Select account...</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.accountName} (Current: {formatPaise(a.currentBalancePaise)})
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            min="0"
            step="0.01"
            value={actualBalanceRupees}
            onChange={(e) => setActualBalanceRupees(e.target.value)}
            placeholder="Actual verified balance ₹"
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          />
          <input
            required
            value={reconcileReason}
            onChange={(e) => setReconcileReason(e.target.value)}
            placeholder="Reconciliation reason (audited)"
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy}
            className="min-h-[40px] rounded-xl px-4 text-xs font-semibold"
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4" />
            Reconcile Balance
          </Button>
        </form>
      </div>

      {/* Account Transaction Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Account Transaction Ledger ({filteredTx.length})
            </h3>
            <p className="text-xs text-slate-500">
              Immutable credit/debit ledger entries across Cash, Bank, and UPI.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={filterAccountId}
              onChange={(e) => setFilterAccountId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName}
                </option>
              ))}
            </select>
            <select
              value={filterSourceType}
              onChange={(e) => setFilterSourceType(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm"
            >
              <option value="">All entry types</option>
              <option value="OPENING_BALANCE">Opening Balance</option>
              <option value="EXPENSE_PAYMENT">Expense Payment</option>
              <option value="TRANSFER_OUT">Transfer Out</option>
              <option value="TRANSFER_IN">Transfer In</option>
              <option value="RECONCILIATION">Reconciliation</option>
              <option value="REVERSAL">Reversal</option>
              <option value="STUDENT_PAYMENT">Student Payment</option>
            </select>
          </div>
        </div>

        {/* Mobile Ledger Cards */}
        <div className="mt-4 space-y-2.5 sm:hidden">
          {filteredTx.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              No ledger transactions match the selected filters.
            </div>
          ) : (
            filteredTx.map((tx) => {
              const acc = accountById.get(tx.accountId);
              return (
                <div
                  key={tx.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {acc?.accountName ?? tx.accountId}
                    </span>
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        tx.direction === 'CREDIT'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {tx.direction === 'CREDIT' ? '+' : '−'}
                      {formatPaise(tx.amountPaise)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700">{tx.description}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{tx.transactionDate}</span>
                    <Badge
                      className={
                        tx.direction === 'CREDIT'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-amber-200 bg-amber-50 text-amber-700'
                      }
                    >
                      {tx.sourceType}
                    </Badge>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Ledger Table */}
        <div className="mt-4 hidden sm:block overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Date</th>
                <th className="px-3.5 py-2.5">Account</th>
                <th className="px-3.5 py-2.5">Type</th>
                <th className="px-3.5 py-2.5">Description</th>
                <th className="px-3.5 py-2.5">Reference</th>
                <th className="px-3.5 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTx.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3.5 py-8 text-center text-slate-500"
                  >
                    No ledger transactions match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => {
                  const acc = accountById.get(tx.accountId);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700">
                        {tx.transactionDate}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                        {acc?.accountName ?? tx.accountId}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <Badge
                          className={
                            tx.direction === 'CREDIT'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-amber-200 bg-amber-50 text-amber-700'
                          }
                        >
                          {tx.sourceType}
                        </Badge>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-700">
                        {tx.description}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-500">
                        {tx.referenceCode ?? '—'}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums ${
                          tx.direction === 'CREDIT'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {tx.direction === 'CREDIT' ? '+' : '−'}
                        {formatPaise(tx.amountPaise)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
