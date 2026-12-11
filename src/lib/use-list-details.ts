"use client";

import { useEffect, useRef, useState } from "react";

export function useListDetails() {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const target = detailsOpen ? backButtonRef.current : triggerRef.current;
    if (!detailsOpen) triggerRef.current = null;
    if (!target?.getClientRects().length) return;

    target.scrollIntoView({ block: detailsOpen ? "start" : "center", behavior: "instant" });
    target.focus({ preventScroll: true });
  }, [detailsOpen]);

  function openDetails(trigger?: HTMLButtonElement) {
    if (!window.matchMedia("(width < 1280px)").matches) return;
    triggerRef.current = trigger ?? null;
    setDetailsOpen(true);
  }

  function closeDetails() {
    setDetailsOpen(false);
  }

  return { detailsOpen, openDetails, closeDetails, backButtonRef };
}
