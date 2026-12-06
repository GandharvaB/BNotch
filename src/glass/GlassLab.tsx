import { useEffect, useRef, useState } from "react";
import "../i18n";
import { IslandContainer } from "../components/IslandContainer";
import { bootstrapEnginePlugins, useEngineStore } from "../engine/engineStore";
import { GestureRecognizer, type RecognizedGesture } from "../engine/gestures";
import { useDemoTimerStore } from "../engine/demos/timerPlugin";
import { openSettingsWindow } from "../lib/tauriBridge";
import { mockDriver } from "../providers/mockDriver";
import { startProviderEngineBridge } from "../providers/providerEngineBridge";
import { useProviderStore } from "../providers/providerStore";
import { dispatchMockAction, setBackendProviderMode } from "../providers/useProvider";
import { useFilesStore } from "../store/filesStore";
import { useEffectiveAccessibility, useGlassStore } from "./glassStore";
import "./GlassLab.css";

type WallpaperId = "aurora" | "sunset" | "light-mesh" | "grid";

const WALLPAPERS: { id: WallpaperId; label: string }[] = [
  { id: "aurora", label: "Aurora Dark" },
  { id: "sunset", label: "Sunset" },
  { id: "light-mesh", label: "Light Mesh" },
  { id: "grid", label: "Refraction Grid" },
];

function TokenSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="glass-lab-slider">
      <span>{label}</span>
      <span>
        {value}
        {unit}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export default function GlassLab() {
  const [wallpaper, setWallpaper] = useState<WallpaperId>("aurora");
  const [gestureLog, setGestureLog] = useState<string[]>([]);
  const harnessRecognizer = useRef(new GestureRecognizer());

  const tokens = useGlassStore((s) => s.tokens);
  const capabilities = useGlassStore((s) => s.capabilities);
  const forceRefraction = useGlassStore((s) => s.forceRefractionPreview);
  const a11yOverrides = useGlassStore((s) => s.a11yOverrides);
  const effectiveA11y = useEffectiveAccessibility();
  const setTheme = useGlassStore((s) => s.setTheme);
  const updateTokens = useGlassStore((s) => s.updateTokens);
  const resetTokens = useGlassStore((s) => s.resetTokens);
  const setForceRefractionPreview = useGlassStore((s) => s.setForceRefractionPreview);
  const setA11yOverride = useGlassStore((s) => s.setA11yOverride);

  const view = useEngineStore((s) => s.machine.view);
  const hovered = useEngineStore((s) => s.machine.hovered);
  const gestureConfig = useEngineStore((s) => s.gestureConfig);
  const updateGestureConfig = useEngineStore((s) => s.updateGestureConfig);
  const dispatch = useEngineStore((s) => s.dispatch);
  const providerMode = useProviderStore((s) => s.mode);
  const mediaState = useProviderStore((s) => s.states.media);
  const [simWinNotif, setSimWinNotif] = useState(false);

  useEffect(() => {
    bootstrapEnginePlugins();
    const stopProviders = startProviderEngineBridge();
    setForceRefractionPreview(true);
    return () => {
      stopProviders();
      setForceRefractionPreview(false);
    };
  }, [setForceRefractionPreview]);

  const emitSyntheticWheel = (deltaX: number, deltaY: number) => {
    const result = harnessRecognizer.current.handleWheel(
      {
        deltaX,
        deltaY,
        timestamp: performance.now(),
        hovered: true,
      },
      gestureConfig,
    );
    if (result) {
      setGestureLog((prev) => [`wheel(${deltaX},${deltaY}) -> ${result}`, ...prev.slice(0, 5)]);
      dispatch({ type: result });
    }
  };

  const emitGestureDirectly = (g: RecognizedGesture) => {
    setGestureLog((prev) => [`harness -> ${g}`, ...prev.slice(0, 5)]);
    dispatch({ type: g });
  };

  return (
    <div className="glass-lab-page" data-testid="glass-lab-page">
      <aside className="glass-lab-sidebar">
        <div>
          <img
            src="/bnotch-logo.jpg"
            alt="BNotch"
            style={{ width: "160px", height: "auto", borderRadius: "9999px", marginBottom: "8px" }}
          />
          <h1 className="glass-lab-title">BNotch Glass Lab</h1>
          <p className="glass-lab-subtitle">
            Tier {capabilities.tier} ({capabilities.os}) · State: {view.kind}
          </p>
        </div>

        <section className="glass-lab-section">
          <h2>Preview State & Theme</h2>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className={`glass-lab-btn ${view.kind === "idle" ? "glass-lab-btn--active" : ""}`}
              onClick={() => {
                dispatch({ type: "activityEnded", activityId: "demo-timer" });
                dispatch({ type: "typingLock", locked: false });
                if (view.kind === "expanded") dispatch({ type: "swipeUp" });
                dispatch({ type: "leave" });
              }}
            >
              Idle (Black)
            </button>
            <button
              type="button"
              className={`glass-lab-btn ${view.kind === "peek" ? "glass-lab-btn--active" : ""}`}
              onClick={() => dispatch({ type: "hover" })}
            >
              Peek
            </button>
            <button
              type="button"
              className={`glass-lab-btn ${view.kind === "compact" ? "glass-lab-btn--active" : ""}`}
              onClick={() => {
                useDemoTimerStore.getState().start(60);
                dispatch({
                  type: "activityStarted",
                  activityId: "demo-timer",
                  priority: 50,
                  timestamp: Date.now(),
                });
                dispatch({ type: "leave" });
              }}
            >
              Compact
            </button>
            <button
              type="button"
              className={`glass-lab-btn ${view.kind === "expanded" ? "glass-lab-btn--active" : ""}`}
              onClick={() => dispatch({ type: "click" })}
            >
              Expanded
            </button>
          </div>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className={`glass-lab-btn ${tokens.theme === "dark" ? "glass-lab-btn--active" : ""}`}
              onClick={() => setTheme("dark")}
            >
              Dark Glass
            </button>
            <button
              type="button"
              className={`glass-lab-btn ${tokens.theme === "light" ? "glass-lab-btn--active" : ""}`}
              onClick={() => setTheme("light")}
            >
              Light Glass
            </button>
            <button type="button" className="glass-lab-btn" onClick={() => resetTokens()}>
              Reset
            </button>
          </div>
          <div className="glass-lab-btn-row">
            {WALLPAPERS.map((wp) => (
              <button
                key={wp.id}
                type="button"
                className={`glass-lab-btn ${wallpaper === wp.id ? "glass-lab-btn--active" : ""}`}
                onClick={() => setWallpaper(wp.id)}
              >
                {wp.label}
              </button>
            ))}
          </div>
        </section>

        <section className="glass-lab-section">
          <h2>Material Tokens</h2>
          <TokenSlider
            label="Blur"
            value={tokens.blurPx}
            min={0}
            max={48}
            unit="px"
            onChange={(blurPx) => updateTokens({ blurPx })}
          />
          <TokenSlider
            label="Saturation"
            value={tokens.saturationPct}
            min={100}
            max={260}
            unit="%"
            onChange={(saturationPct) => updateTokens({ saturationPct })}
          />
          <label className="glass-lab-slider">
            <span>Tint Color</span>
            <input
              type="color"
              value={tokens.tintColor}
              onChange={(e) => updateTokens({ tintColor: e.target.value })}
            />
          </label>
          <TokenSlider
            label="Tint Opacity"
            value={tokens.tintOpacity}
            min={0}
            max={1}
            step={0.02}
            onChange={(tintOpacity) => updateTokens({ tintOpacity })}
          />
          <TokenSlider
            label="Specular Intensity"
            value={tokens.specularIntensity}
            min={0}
            max={1}
            step={0.02}
            onChange={(specularIntensity) => updateTokens({ specularIntensity })}
          />
          <TokenSlider
            label="Specular Radius"
            value={tokens.specularRadiusPx}
            min={60}
            max={340}
            unit="px"
            onChange={(specularRadiusPx) => updateTokens({ specularRadiusPx })}
          />
          <TokenSlider
            label="Rim Opacity"
            value={tokens.rimOpacity}
            min={0}
            max={1}
            step={0.02}
            onChange={(rimOpacity) => updateTokens({ rimOpacity })}
          />
          <TokenSlider
            label="Rim Width"
            value={tokens.rimWidthPx}
            min={0.5}
            max={4}
            step={0.25}
            unit="px"
            onChange={(rimWidthPx) => updateTokens({ rimWidthPx })}
          />
          <TokenSlider
            label="Refraction Strength"
            value={tokens.refractionStrength}
            min={0}
            max={45}
            onChange={(refractionStrength) => updateTokens({ refractionStrength })}
          />
          <TokenSlider
            label="Inner Shadow"
            value={tokens.innerShadowOpacity}
            min={0}
            max={0.9}
            step={0.02}
            onChange={(innerShadowOpacity) => updateTokens({ innerShadowOpacity })}
          />
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={forceRefraction}
              onChange={(e) => setForceRefractionPreview(e.target.checked)}
            />
            Preview SVG feDisplacementMap
          </label>
        </section>

        <section className="glass-lab-section">
          <h2>Radii & Springs</h2>
          <TokenSlider
            label="Peek Radius"
            value={tokens.peekRadiusPx}
            min={8}
            max={40}
            unit="px"
            onChange={(peekRadiusPx) => updateTokens({ peekRadiusPx })}
          />
          <TokenSlider
            label="Compact Radius"
            value={tokens.compactRadiusPx}
            min={8}
            max={40}
            unit="px"
            onChange={(compactRadiusPx) => updateTokens({ compactRadiusPx })}
          />
          <TokenSlider
            label="Expanded Radius"
            value={tokens.expandedRadiusPx}
            min={10}
            max={44}
            unit="px"
            onChange={(expandedRadiusPx) => updateTokens({ expandedRadiusPx })}
          />
          <TokenSlider
            label="Morph Stiffness"
            value={tokens.morphSpring.stiffness}
            min={120}
            max={700}
            step={10}
            onChange={(stiffness) =>
              updateTokens({ morphSpring: { ...tokens.morphSpring, stiffness } })
            }
          />
          <TokenSlider
            label="Morph Damping"
            value={tokens.morphSpring.damping}
            min={12}
            max={60}
            onChange={(damping) =>
              updateTokens({ morphSpring: { ...tokens.morphSpring, damping } })
            }
          />
        </section>

        <section className="glass-lab-section">
          <h2>Accessibility Simulation</h2>
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={effectiveA11y.reduceTransparency}
              onChange={(e) =>
                setA11yOverride({
                  reduceTransparency:
                    a11yOverrides.reduceTransparency === null ? e.target.checked : null,
                })
              }
            />
            Reduce Transparency
          </label>
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={effectiveA11y.increaseContrast}
              onChange={(e) =>
                setA11yOverride({
                  increaseContrast:
                    a11yOverrides.increaseContrast === null ? e.target.checked : null,
                })
              }
            />
            Increase Contrast
          </label>
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={effectiveA11y.reduceMotion}
              onChange={(e) =>
                setA11yOverride({
                  reduceMotion: a11yOverrides.reduceMotion === null ? e.target.checked : null,
                })
              }
            />
            Reduce Motion
          </label>
        </section>

        <section className="glass-lab-section">
          <h2>Gesture Test Harness</h2>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitSyntheticWheel(0, 60)}
            >
              Wheel Down
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitSyntheticWheel(0, -60)}
            >
              Wheel Up
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitSyntheticWheel(60, 0)}
            >
              Wheel Next
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitSyntheticWheel(-60, 0)}
            >
              Wheel Prev
            </button>
          </div>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitGestureDirectly("swipeDown")}
            >
              Swipe Down
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitGestureDirectly("swipeUp")}
            >
              Swipe Up
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitGestureDirectly("swipeLeft")}
            >
              Swipe Left
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => emitGestureDirectly("swipeRight")}
            >
              Swipe Right
            </button>
          </div>
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={gestureConfig.invertVertical}
              onChange={(e) => updateGestureConfig({ invertVertical: e.target.checked })}
            />
            Invert vertical
          </label>
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={gestureConfig.invertHorizontal}
              onChange={(e) => updateGestureConfig({ invertHorizontal: e.target.checked })}
            />
            Invert horizontal
          </label>
        </section>

        <section className="glass-lab-section" data-testid="glass-lab-mock-providers">
          <h2>Mock Provider Driver</h2>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className={`glass-lab-btn ${providerMode === "mock" ? "glass-lab-btn--active" : ""}`}
              onClick={() =>
                void setBackendProviderMode(providerMode === "mock" ? "native" : "mock")
              }
            >
              Mode: {providerMode}
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => void dispatchMockAction({ command: "mediaTogglePlay" })}
            >
              {mediaState.kind === "ready" && mediaState.data.is_playing
                ? "Pause Media"
                : "Play Media"}
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => void dispatchMockAction({ command: "mediaNextTrack" })}
            >
              Next Track
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => void dispatchMockAction({ command: "mediaPrevTrack" })}
            >
              Prev Track
            </button>
          </div>
          <div className="glass-lab-btn-row">
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() =>
                void dispatchMockAction({
                  command: "calendarTriggerSoon",
                  title: "Release Standup",
                  minutes_from_now: 5,
                })
              }
            >
              Event Starting Soon
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() =>
                void dispatchMockAction({
                  command: "powerSetPlugged",
                  on_ac_power: true,
                  battery_percent: 84,
                })
              }
            >
              Plug AC
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => {
                const next = !simWinNotif;
                setSimWinNotif(next);
                mockDriver.setNotificationsSupported(next);
              }}
            >
              {simWinNotif ? "Simulate macOS" : "Simulate Win11"}
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => {
                void useFilesStore.getState().ingestPaths(["/Users/demo/Desktop/design-brief.pdf"]);
                useFilesStore.getState().setDropOverlayManualOpen(true);
              }}
            >
              Simulate Drop
            </button>
            <button
              type="button"
              className="glass-lab-btn"
              onClick={() => void openSettingsWindow()}
            >
              Open Settings
            </button>
          </div>
        </section>
      </aside>

      <main className={`glass-lab-stage-wrap glass-lab-wallpaper--${wallpaper}`}>
        <div className="glass-lab-canvas-frame">
          <IslandContainer previewMode />
        </div>
        <div className="glass-lab-gesture-log">
          <div>
            hover={String(hovered)} · state={view.kind} · tier={capabilities.tier} · a11y=[
            {effectiveA11y.reduceTransparency ? "RT " : ""}
            {effectiveA11y.increaseContrast ? "IC " : ""}
            {effectiveA11y.reduceMotion ? "RM" : ""}]
          </div>
          {gestureLog.map((line, i) => (
            <div key={`${i}-${line}`}>{line}</div>
          ))}
        </div>
      </main>
    </div>
  );
}
