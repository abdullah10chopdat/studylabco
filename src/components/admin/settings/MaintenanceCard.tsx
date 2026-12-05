"use client";

import { useState, useTransition } from "react";
import { setMaintenance } from "@/app/admin/(secure)/settings/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { TextareaField } from "@/components/ui/Field";
import { InfoTip } from "@/components/ui/InfoTip";
import { MAX_MAINTENANCE_MESSAGE } from "@/lib/admin/settings-validation";

export const MAINTENANCE_HELP =
  "Turn on while changes are being made. Parents see a maintenance page and can't book, sign up or log in to their account. You can still use the admin and see the full site.";

/**
 * The maintenance switch. Turning it ON asks first ("Take the website down for maintenance?"); turning it OFF is one click.
 * It saves on its own (not with the big settings form), so a stale settings page can never switch it back.
 */
export function MaintenanceCard({ initialOn, initialMessage }: { initialOn: boolean; initialMessage: string }) {
  const [on, setOn] = useState(initialOn);
  const [message, setMessage] = useState(initialMessage);
  const [saved, setSaved] = useState(initialMessage);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const [pending, start] = useTransition();

  const save = (nextOn: boolean, text: string, done: string) =>
    start(async () => {
      const res = await setMaintenance(nextOn, text);
      if (res.ok) {
        setOn(nextOn);
        setSaved(text);
        setConfirming(false);
        setResult({ ok: true, text: done });
      } else {
        setResult({ ok: false, text: res.message });
      }
    });

  return (
    <Card as="section" aria-labelledby="maintenance-h" className="flex flex-col gap-4 p-4 sm:p-6">
      <h2 id="maintenance-h" className="text-h2">
        Maintenance mode
      </h2>
      <div className="flex flex-wrap items-start gap-x-1">
        <Checkbox
          className="min-w-0 flex-1 pt-2.5"
          label="Maintenance mode"
          description={on ? "On: parents see the maintenance page. You still see the whole site." : "Off: the website is open as normal."}
          name="maintenanceMode"
          checked={on}
          disabled={pending}
          onChange={(e) => {
            setResult(undefined);
            if (e.target.checked) setConfirming(true);
            else save(false, message.trim(), "Maintenance mode is off. The website is open again.");
          }}
        />
        <InfoTip label="Maintenance mode setting" text={MAINTENANCE_HELP} />
      </div>

      {confirming ? (
        <div role="alertdialog" aria-labelledby="maintenance-confirm-h" className="flex flex-col gap-3 rounded-field border-2 border-navy-900 bg-sky-50 p-4">
          <p id="maintenance-confirm-h" className="font-display font-medium">
            Take the website down for maintenance?
          </p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={pending} onClick={() => save(true, message.trim(), "Maintenance mode is on. Parents now see the maintenance page.")}>
              Yes, turn it on
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      <TextareaField
        label="Message for parents (optional)"
        name="maintenanceMessage"
        hint={`Shown on the maintenance page. Leave empty for the standard wording. ${message.length}/${MAX_MAINTENANCE_MESSAGE}`}
        rows={3}
        maxLength={MAX_MAINTENANCE_MESSAGE}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={pending || message.trim() === saved.trim()} onClick={() => save(on, message.trim(), "Message saved.")}>
          Save message
        </Button>
        {result ? (
          <p role={result.ok ? "status" : "alert"} className={result.ok ? "font-semibold text-success-700" : "font-semibold text-danger-700"}>
            {result.text}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
