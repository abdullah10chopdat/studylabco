"use client";

import { useState, useTransition } from "react";
import { setOffer } from "@/app/admin/(secure)/settings/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextareaField } from "@/components/ui/Field";
import { bannerStatusLine, MAX_OFFER_BANNER } from "@/lib/offer";
import type { OfferErrors } from "@/lib/admin/settings-validation";

export const OFFER_BANNER_HELP =
  "The line shown in a bar at the very top of every public and parent page (not the admin), linking to the Lessons page. Leave it empty for no banner. It also needs the offer end date below.";
export const OFFER_ENDS_HELP =
  "The last day the banner shows. It disappears by itself after this day (UK time), so there is nothing to switch off. It is also the last day a new family can earn the price lock.";
export const PRICE_LOCK_HELP =
  "A family who books an Assessment Lesson on or before the offer end date keeps today's 1-to-1 prices for every lesson up to and including this date, even after you raise prices. They always pay the lower of the two. Leave it empty to stop locking new families. Families already locked are not changed; edit them on their family page.";

/**
 * The opening offer: banner text, the day it ends, and how long the family price lock lasts.
 * It saves on its own (not with the big settings form), so a stale settings page can never overwrite it.
 * `statusLine` is worked out on the server ("Banner showing until 5 Jan" or "Banner not showing").
 */
export function OfferCard({
  initial,
  statusLine,
}: {
  initial: { bannerText: string; endsOn: string; lockUntil: string };
  statusLine: string;
}) {
  const [bannerText, setBannerText] = useState(initial.bannerText);
  const [endsOn, setEndsOn] = useState(initial.endsOn);
  const [lockUntil, setLockUntil] = useState(initial.lockUntil);
  const [errors, setErrors] = useState<OfferErrors>({});
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const [status, setStatus] = useState(statusLine);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setResult(undefined);
      const res = await setOffer(bannerText, endsOn, lockUntil);
      if (res.ok) {
        setErrors({});
        setResult({ ok: true, text: "Opening offer saved." });
        setStatus(bannerStatusLine({ offerBannerText: bannerText.trim() || null, offerEndsOn: endsOn || null }, new Date()));
      } else {
        setErrors(res.errors);
        setResult({ ok: false, text: res.message });
      }
    });

  return (
    <Card as="section" aria-labelledby="offer-h" className="flex flex-col gap-4 p-4 sm:p-6">
      <h2 id="offer-h" className="text-h2">
        Opening offer
      </h2>
      <p data-testid="offer-status" role="status" className="font-semibold text-navy-700">
        {status}
      </p>
      <TextareaField
        label="Banner text"
        name="offerBannerText"
        info={{ label: "Banner text", text: OFFER_BANNER_HELP }}
        hint={`For example: Opening offer: today's prices end 5 January. Book an Assessment by then to keep them until Easter. ${bannerText.length}/${MAX_OFFER_BANNER}`}
        rows={3}
        maxLength={MAX_OFFER_BANNER}
        value={bannerText}
        error={errors.bannerText}
        onChange={(e) => setBannerText(e.target.value)}
      />
      <Field
        label="Offer end date"
        name="offerEndsOn"
        type="date"
        info={{ label: "Offer end date", text: OFFER_ENDS_HELP }}
        hint="The last day of the offer."
        value={endsOn}
        error={errors.endsOn}
        onChange={(e) => setEndsOn(e.target.value)}
      />
      <Field
        label="Price lock end date"
        name="priceLockUntil"
        type="date"
        info={{ label: "Price lock end date", text: PRICE_LOCK_HELP }}
        hint="The last lesson date the locked 1-to-1 prices cover, for example the end of the Easter holidays."
        value={lockUntil}
        error={errors.lockUntil}
        onChange={(e) => setLockUntil(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save opening offer"}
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
