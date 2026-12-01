"use client";

import { useEffect, useState } from "react";

import { assistantOn } from "@/src/functions/assistant-view";

/** Whether the Help Centre Assistant is on (false until the backend says so; ACA-2732). */
export function useAssistantOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void assistantOn().then((v) => {
      if (live) setOn(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return on;
}
