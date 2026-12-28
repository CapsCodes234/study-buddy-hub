import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  install,
  manualGuide,
  mayInvite,
  stopInviting,
  useInstall,
  type Guide,
} from "@/lib/install";

const delay = 6000;

const steps: Record<Guide | "menu", string[]> = {
  ios: [
    "Tap Share in the browser’s toolbar. It can be inside the ••• menu.",
    "Choose Add to Home Screen, then Add.",
    "Open Study Buddy Hub from its new icon.",
  ],
  mac: [
    "In Safari’s menu bar, choose File, then Add to Dock.",
    "Choose Add, then open Study Buddy Hub from the Dock.",
  ],
  android: [
    "Open the browser’s menu.",
    "Choose Install or Add to Home screen, then confirm.",
  ],
  menu: [
    "Open the browser’s menu.",
    "Choose Install app or Add to Home screen, then confirm.",
  ],
};

const hints: Partial<Record<Guide | "menu", string>> = {
  ios: "No such option? Open this page in Safari.",
  mac: "This needs macOS Sonoma or later.",
};

/** Someone is in the middle of something, or isn't looking. */
const occupied = () =>
  document.hidden ||
  !!document.querySelector("[role=dialog], [role=alertdialog], [role=menu]") ||
  !!document.activeElement?.matches("input, textarea, select, [contenteditable]");

/** Offers the installed app to visitors who can install it. It never takes the focus by itself. */
export function InstallInvitation() {
  const { offer, installed } = useInstall();
  const [guide] = useState(manualGuide);
  const [due, setDue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState<Guide | "menu" | null>(null);
  const card = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!mayInvite()) return;
    let timer = window.setTimeout(function show() {
      if (occupied()) timer = window.setTimeout(show, 1000);
      else setDue(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (help) heading.current?.focus();
  }, [help]);

  const open = due && !installed && !!(offer || guide || busy || help);

  function close() {
    stopInviting();
    // Keep the reading position for people who use a keyboard or a screen reader.
    if (card.current?.contains(document.activeElement)) {
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }
    setDue(false);
  }

  async function start() {
    if (!offer) return setHelp(guide ?? "menu");
    setBusy(true);
    const result = await install();
    setBusy(false);
    if (result === "unavailable") setHelp("menu");
    else close();
  }

  return (
    <>
      <p role="status" className="sr-only">
        {open && !help ? "You can install Study Buddy Hub as an app." : ""}
      </p>
      {open && (
        <aside
          ref={card}
          aria-labelledby="install-heading"
          className="landing-install fixed inset-x-3 bottom-3 z-40 mx-auto max-h-[calc(100dvh-6rem)] max-w-md overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-lg sm:left-auto sm:right-4 sm:bottom-4 sm:mx-0 sm:w-[25rem]"
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <div className="flex gap-3">
            <img
              src="/icons/icon-192.png"
              alt=""
              width={44}
              height={44}
              className="size-11 shrink-0 rounded-xl"
            />
            <div className="min-w-0 text-sm leading-relaxed">
              <h2
                id="install-heading"
                ref={heading}
                tabIndex={-1}
                className="text-base font-semibold leading-snug outline-none"
              >
                {help ? "How to install the app" : "Install Study Buddy Hub"}
              </h2>
              {help ? (
                <>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    {steps[help].map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  {hints[help] && (
                    <p className="mt-2 text-muted-foreground">{hints[help]}</p>
                  )}
                </>
              ) : (
                <p className="mt-1 text-muted-foreground">
                  {guide === "ios"
                    ? "Open it from your Home Screen, full screen, and get study reminders on this device. No app store needed."
                    : "Open it from its own icon, in its own window, with your planner close at hand. No app store needed."}
                </p>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {help ? (
              <Button className="h-11" onClick={close}>
                Got it
              </Button>
            ) : (
              <>
                <Button variant="ghost" className="h-11" onClick={close}>
                  Not now
                </Button>
                <Button className="h-11" disabled={busy} onClick={() => void start()}>
                  <Download aria-hidden="true" />
                  Install app
                </Button>
              </>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
