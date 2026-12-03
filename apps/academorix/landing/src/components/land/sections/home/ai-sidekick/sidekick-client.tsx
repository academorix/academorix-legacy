"use client";

/**
 * The stage of the Academorix AI sidekick section (ACA-2386; the prototype's `.stage`): the intro
 * (the AI mark wakes, "Pick who you are", four role cards), the tabs with Replay and "Skip to the
 * answer", and the four role demos. The play order is the pure machine in `./machine.ts`; this file
 * only feeds it events and runs the waits it names.
 *
 * Motion (ui.md 5g.11, ACA-2385): the one in-view rule (`useDemoInView` on the stage): nothing
 * starts before the stage is 25 % (or 200 px) in view; each return starts the view on screen again;
 * the pointer or keyboard focus on the stage, a hidden tab and leaving the view hold it. The waits
 * are one timer made and cleared inside an effect keyed on the wait and its clock, and the hold
 * after an answer is the tab's progress line (`TabProgress`), so the line and the move to the next
 * role never drift apart. The tip and the four role cards are the stage's resting frame (ACA-2815): they are in the markup shown, before the stage is ever in view, while the mark wakes, and under reduced motion and on the server, so a stage that never meets the in-view rule is a readable intro, never an empty box; only the mark's wake is motion. Under reduced motion (and on the server) the tip and the role cards show
 * at once, each demo shows its finished answer, and nothing advances on its own; the cards, tabs and
 * Replay still work.
 *
 * Tabs are the library's (React Aria): arrow keys (mirrored in right to left), Home and End move
 * between them and select as they go.
 *
 * Size: the stage has one height from the first frame (ai-sidekick-shell.css). The bar and every
 * view share one grid; the intro and the four demos are all rendered in the same cell (the ones not
 * shown are hidden and inert), so the cell is as tall as the tallest view's natural height (never
 * below `--aisk-h`, the tallest finished demo per breakpoint). Each demo fills the cell to the
 * stage's padding; only its conversation grows as it plays, and that is size-contained and scrolls
 * inside. The intro spans the bar's row too, so its role cards sit centred in the whole stage.
 * Nothing on the page moves between phases, roles or languages.
 */
import { Button, Tabs } from "@heroui/react";
import { ArrowRight, ArrowRotateLeft, ChevronsRight } from "@gravity-ui/icons";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  type ComponentType,
  type CSSProperties,
  type Key,
} from "react";

import { AiMark } from "@/src/components/land/brand/ai-mark";
import { useDemoInView, useTabHidden } from "@/src/components/land/kit/in-view";
import { TabProgress } from "@/src/components/land/util/tab-progress";
import type { AiSidekickShellCopy } from "@/src/constants/marketing/content/ai-sidekick-shell.constant";

import { CoachDemo } from "./demo-coach";
import { FamilyDemo } from "./demo-family";
import { OwnerDemo } from "./demo-owner";
import { VisionDemo } from "./demo-vision";
import { INVITE_ROLE, ROLE_ICONS } from "./fixtures-shell";
import {
  ADVANCE_MS,
  INITIAL_SIDEKICK,
  canReplay,
  canSkip,
  demoPlaying,
  sidekickReducer,
  timerFor,
  type SidekickState,
} from "./machine";
import { SIDEKICK_ROLES, type DemoProps, type SidekickRole } from "./types";

const DEMOS: Readonly<Record<SidekickRole, ComponentType<DemoProps>>> = {
  owner: OwnerDemo,
  coach: CoachDemo,
  family: FamilyDemo,
  vision: VisionDemo,
};

const isRole = (k: Key): k is SidekickRole => SIDEKICK_ROLES.includes(k as SidekickRole);

/**
 * Run the wait the machine names (`timerFor`) while its clock runs. A pause keeps the time already
 * waited; a new wait starts from its full length. The hold after an answer is not run here: the
 * tab's progress line ends it.
 */
function useMachineWait(
  state: SidekickState,
  reduced: boolean,
  clocks: { play: boolean; advance: boolean },
  dispatch: (e: { type: "woke" | "introDone" }) => void,
) {
  const timer = timerFor(state, reduced);
  const wait = timer && timer.event !== "advance" ? timer : null;
  const event = wait ? (wait.event as "woke" | "introDone") : null;
  const ms = wait ? wait.ms : 0;
  const on = wait ? clocks[wait.clock] || ms === 0 : false;
  const key = event ? `${event}:${ms}:${state.introRound}` : "";
  const left = useRef<{ key: string; ms: number }>({ key: "", ms: 0 });

  useEffect(() => {
    if (!event || !on) return;
    if (left.current.key !== key) left.current = { key, ms };
    const started = performance.now();
    const t = window.setTimeout(() => dispatch({ type: event }), left.current.ms);
    return () => {
      window.clearTimeout(t);
      left.current.ms = Math.max(0, left.current.ms - (performance.now() - started));
    };
  }, [key, event, ms, on, dispatch]);
}

export function SidekickStage({
  copy,
  locale,
}: {
  copy: AiSidekickShellCopy;
  /** The page's locale: each demo reads its own copy by it. */
  locale: string;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(sidekickReducer, INITIAL_SIDEKICK);
  const reducedNow = useRef(true);
  const demo = useDemoInView(stage, {
    onEnter: () => dispatch({ type: "enter", reduced: reducedNow.current }),
  });
  const { inView, running, reduced, markChange } = demo;
  useEffect(() => {
    reducedNow.current = reduced;
  }, [reduced]);

  // the kit's `running` is: in view, tab shown, not held, motion allowed. `held` is the pointer or
  // keyboard focus on the stage while it would otherwise run.
  const hidden = useTabHidden();
  const shown = inView && !hidden && !reduced;
  const held = shown && !running;
  useMachineWait(state, reduced, { play: shown, advance: running }, dispatch);

  const intro = state.view === "intro";
  const env = { inView, hidden, held, reduced };

  // one `onDone` per role and round, so a late report from an earlier round is ignored
  const rounds = state.rounds;
  const done = useCallback(
    (role: SidekickRole) => dispatch({ type: "done", role, round: rounds[role] }),
    [rounds],
  );
  const onDone = {
    owner: useCallback(() => done("owner"), [done]),
    coach: useCallback(() => done("coach"), [done]),
    family: useCallback(() => done("family"), [done]),
    vision: useCallback(() => done("vision"), [done]),
  } satisfies Record<SidekickRole, () => void>;

  const pick = (role: SidekickRole) => dispatch({ type: "pick", role });
  const tabKey: SidekickRole = state.view === "intro" ? "owner" : state.view;
  const markState = reduced ? "still" : state.phase === "idle" ? "armed" : "wake";

  return (
    <div
      ref={stage}
      aria-label={copy.stageLabel}
      className="aisk-stage"
      data-held={held && !state.chosen ? "" : undefined}
      data-phase={state.phase}
      data-view={state.view}
      role="region"
    >
      <Tabs
        className="aisk-tabs-root"
        selectedKey={tabKey}
        onSelectionChange={(k: Key) => {
          if (isRole(k)) pick(k);
        }}
      >
        <div className="aisk-bar" inert={intro}>
          <Tabs.ListContainer className="aisk-tabs">
            <Tabs.List aria-label={copy.tabsLabel}>
              {SIDEKICK_ROLES.map((role) => (
                <Tabs.Tab key={role} className="aisk-tab" id={role}>
                  {copy.roles[role].name}
                  {!reduced && !intro && state.view === role && state.phase === "hold" ? (
                    <TabProgress
                      key={state.rounds[role]}
                      holdMs={ADVANCE_MS}
                      run={running}
                      state="active"
                      onDone={() => dispatch({ type: "advance" })}
                    />
                  ) : null}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          <div aria-label={copy.controlsLabel} className="aisk-ctrls" role="group">
            <Button
              className="aisk-ctl"
              isDisabled={!canReplay(state)}
              size="sm"
              variant="ghost"
              onPress={() => dispatch({ type: "replay" })}
            >
              {/* rtl-physical: the replay arrow is mirrored in ai-sidekick-shell.css */}
              <ArrowRotateLeft aria-hidden="true" className="aisk-ctl-i aisk-flip" />
              {copy.replay}
            </Button>
            <Button
              className="aisk-ctl"
              isDisabled={!canSkip(state, reduced)}
              size="sm"
              variant="ghost"
              onPress={() => dispatch({ type: "skip" })}
            >
              {/* rtl-physical: the chevrons are mirrored in ai-sidekick-shell.css */}
              <ChevronsRight aria-hidden="true" className="aisk-ctl-i aisk-flip" />
              {copy.skip}
            </Button>
          </div>
        </div>

        <div className="aisk-views">
          <div className="aisk-view aisk-intro" data-on={intro ? "" : undefined} inert={!intro}>
            <div className="aisk-wake">
              <span
                key={state.introRound}
                aria-hidden="true"
                className="aisk-mark"
                data-mark={markState}
              >
                <span className="aisk-ring" />
                <AiMark className="aisk-mark-svg" />
              </span>
              <p className="aisk-tip" data-in="">
                <span className="aisk-tip-t">{copy.tip.title}</span>
                <span className="aisk-tip-s">{copy.tip.sub}</span>
              </p>
            </div>
            <ul aria-label={copy.rolesLabel} className="aisk-roles" data-in="">
              {SIDEKICK_ROLES.map((role, i) => {
                const Icon = ROLE_ICONS[role];
                const words = copy.roles[role];
                return (
                  <li key={role} style={{ "--aisk-i": i } as CSSProperties}>
                    <button className="aisk-role" type="button" onClick={() => pick(role)}>
                      <span className="aisk-role-top">
                        <span aria-hidden="true" className="aisk-role-ico">
                          <Icon />
                        </span>
                        {role === INVITE_ROLE ? (
                          <span className="aisk-invite">{copy.invite}</span>
                        ) : null}
                        {/* rtl-physical: the arrow is mirrored in ai-sidekick-shell.css */}
                        <ArrowRight aria-hidden="true" className="aisk-role-go aisk-flip" />
                      </span>
                      <span className="aisk-role-name">{words.name}</span>
                      <span className="aisk-role-desc">{words.desc}</span>
                      <span className="aisk-role-q">{words.question}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {SIDEKICK_ROLES.map((role) => {
            const Demo = DEMOS[role];
            const on = state.view === role;
            return (
              <Tabs.Panel
                key={role}
                shouldForceMount
                className="aisk-view aisk-panel"
                data-on={on ? "" : undefined}
                id={role}
                inert={!on}
              >
                <Demo
                  locale={locale}
                  markChange={markChange}
                  playing={demoPlaying(state, role, env)}
                  reduced={reduced}
                  round={state.rounds[role]}
                  skip={on && state.skip}
                  onDone={onDone[role]}
                />
              </Tabs.Panel>
            );
          })}
        </div>
      </Tabs>
    </div>
  );
}
