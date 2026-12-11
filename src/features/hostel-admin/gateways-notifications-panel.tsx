import { useState, type FormEvent } from 'react';
import { Bell, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type HostelBillingApiClient,
  type NotificationEventType,
  type NotificationLogDto,
  type NotificationTemplateDto,
} from '@/lib/hostel-billing-api';

interface NotificationsPanelProps {
  api: HostelBillingApiClient;
  templates: NotificationTemplateDto[];
  logs: NotificationLogDto[];
  onChanged: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export function NotificationsConfigPanel({
  api,
  templates,
  logs,
  onChanged,
  onError,
  onSuccess,
}: NotificationsPanelProps) {
  const [busy, setBusy] = useState(false);
  const [editingEvent, setEditingEvent] = useState<NotificationEventType>(
    'INVOICE_GENERATED'
  );

  const activeTemplate = templates.find((t) => t.eventType === editingEvent);
  const [subject, setSubject] = useState(activeTemplate?.subjectTemplate ?? '');
  const [body, setBody] = useState(activeTemplate?.bodyTemplate ?? '');
  const [emailEnabled, setEmailEnabled] = useState(
    activeTemplate?.emailEnabled ?? true
  );
  const [inAppEnabled, setInAppEnabled] = useState(
    activeTemplate?.inAppEnabled ?? true
  );
  const [smsEnabled, setSmsEnabled] = useState(
    activeTemplate?.smsEnabled ?? false
  );
  const [whatsappEnabled, setWhatsappEnabled] = useState(
    activeTemplate?.whatsappEnabled ?? false
  );

  const selectTemplateEvent = (eventType: NotificationEventType) => {
    setEditingEvent(eventType);
    const tpl = templates.find((t) => t.eventType === eventType);
    if (tpl) {
      setSubject(tpl.subjectTemplate);
      setBody(tpl.bodyTemplate);
      setEmailEnabled(tpl.emailEnabled);
      setInAppEnabled(tpl.inAppEnabled);
      setSmsEnabled(tpl.smsEnabled);
      setWhatsappEnabled(tpl.whatsappEnabled);
    }
  };

  const handleSaveTemplate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.saveNotificationTemplate({
        eventType: editingEvent,
        subjectTemplate:
          subject || activeTemplate?.subjectTemplate || `${editingEvent} alert`,
        bodyTemplate:
          body ||
          activeTemplate?.bodyTemplate ||
          'Hello {{studentName}}, update for {{invoiceNumber}}.',
        emailEnabled,
        inAppEnabled,
        smsEnabled,
        whatsappEnabled,
        isActive: true,
      });
      await onChanged();
      onSuccess(`Saved ${editingEvent} notification template & channel rules.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save template.');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchReminders = async () => {
    setBusy(true);
    try {
      const result = await api.dispatchDueReminders();
      await onChanged();
      onSuccess(
        `Reminder sweep finished: ${result.upcomingSent} upcoming, ${result.overdueSent} overdue alerts queued (deduplicated).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Reminder sweep failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Financial Notification Templates & Delivery History
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Customize per-hostel financial alert templates and channel preferences powered by platform-managed email/messaging infrastructure.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void handleDispatchReminders()}
        >
          <Send className="h-4 w-4" />
          Run Due & Overdue Sweep
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Bell className="h-4 w-4 text-indigo-600" />
            Edit Event Template
          </h2>
          <form onSubmit={(e) => void handleSaveTemplate(e)} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="nt-event" className="block text-sm font-medium text-slate-800">
                Financial Event
              </label>
              <select
                id="nt-event"
                className="block w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                value={editingEvent}
                onChange={(e) =>
                  selectTemplateEvent(e.target.value as NotificationEventType)
                }
              >
                <option value="INVOICE_GENERATED">INVOICE_GENERATED</option>
                <option value="UPCOMING_DUE_DATE">UPCOMING_DUE_DATE</option>
                <option value="OVERDUE_PAYMENT">OVERDUE_PAYMENT</option>
                <option value="PAYMENT_SUCCEEDED">PAYMENT_SUCCEEDED</option>
                <option value="PAYMENT_FAILED">PAYMENT_FAILED</option>
                <option value="REFUND_OR_CREDIT">REFUND_OR_CREDIT</option>
              </select>
            </div>

            <Input
              id="nt-subject"
              label="Subject Template"
              value={subject || activeTemplate?.subjectTemplate || ''}
              onChange={(e) => setSubject(e.target.value)}
              required
            />

            <div className="space-y-1.5">
              <label htmlFor="nt-body" className="block text-sm font-medium text-slate-800">
                Body Template (Variables: {'{{studentName}}'}, {'{{amount}}'}, {'{{invoiceNumber}}'}, {'{{dueDate}}'})
              </label>
              <textarea
                id="nt-body"
                rows={3}
                className="block w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900"
                value={body || activeTemplate?.bodyTemplate || ''}
                onChange={(e) => setBody(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={emailEnabled}
                  onChange={(e) => setEmailEnabled(e.target.checked)}
                />
                Email Channel
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={inAppEnabled}
                  onChange={(e) => setInAppEnabled(e.target.checked)}
                />
                In-App Channel
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={smsEnabled}
                  onChange={(e) => setSmsEnabled(e.target.checked)}
                />
                SMS Channel
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={whatsappEnabled}
                  onChange={(e) => setWhatsappEnabled(e.target.checked)}
                />
                WhatsApp Channel
              </label>
            </div>

            <Button type="submit" disabled={busy} fullWidth>
              Save Template & Channels
            </Button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Idempotent Notification Delivery Log ({logs.length})
          </h2>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
            {logs.length === 0 ? (
              <p className="py-4 text-slate-500">
                No notifications dispatched yet for this hostel.
              </p>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {log.eventType} · {log.channel}
                    </span>
                    <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800">
                      {log.status}
                    </Badge>
                  </div>
                  <p className="text-slate-700">{log.subject}</p>
                  <p className="text-slate-500">To: {log.recipient}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
