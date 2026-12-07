"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LegacyStudioLinks() {
  const router = useRouter();
  useEffect(() => {
    const forward = () => {
      const hash = location.hash;
      if (["#work", "#project-archive", "#studio", "#pricing"].includes(hash)) {
        router.replace(`/studio${location.search}${hash}`);
      }
    };
    forward();
    window.addEventListener("hashchange", forward);
    return () => window.removeEventListener("hashchange", forward);
  }, [router]);
  return null;
}
