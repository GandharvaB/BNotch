import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fetchCameraPermissionState,
  isTauriRuntime,
  openCameraSettings,
  requestNativeCameraPermission,
} from "../../lib/tauriBridge";

type CameraPermState = "unknown" | "granted" | "prompt" | "denied";

async function inspectCameraPermissionWithoutPrompt(): Promise<CameraPermState> {
  if (isTauriRuntime()) {
    try {
      const osState = await fetchCameraPermissionState();
      if (osState === "granted") return "granted";
      if (osState === "denied" || osState === "restricted") return "denied";
      if (osState === "not_determined") return "prompt";
    } catch {
      // Fall back to WebView capability probing.
    }
  }

  if (typeof navigator === "undefined" || !navigator.mediaDevices) {
    return "denied";
  }

  try {
    if ("permissions" in navigator && typeof navigator.permissions.query === "function") {
      const status = await navigator.permissions.query({ name: "camera" as PermissionName });
      if (status.state === "granted") return "granted";
      if (status.state === "denied") return "denied";
      if (status.state === "prompt") return "prompt";
    }
  } catch {
    // WebKit / WKWebView may throw for PermissionName 'camera'; fall back cleanly to device labels
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const hasLabeledCamera = devices.some(
      (d) => d.kind === "videoinput" && d.label.trim().length > 0,
    );
    return hasLabeledCamera ? "granted" : "prompt";
  } catch {
    return "unknown";
  }
}

export function MirrorWidget() {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [permState, setPermState] = useState<CameraPermState>("prompt");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void inspectCameraPermissionWithoutPrompt().then((state) => {
      if (!mounted) return;
      setPermState(state);
      if (state === "denied") {
        setErrorMsg(t("widgets.mirror.osDenied"));
      }
    });
    return () => {
      mounted = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
      }
    };
  }, [t]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setActive(false);
  };

  const requestOrStartCamera = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (isTauriRuntime()) {
        const osState = await requestNativeCameraPermission();
        if (osState === "denied" || osState === "restricted") {
          setPermState("denied");
          setActive(false);
          setErrorMsg(t("widgets.mirror.osDenied"));
          return;
        }
      }

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setPermState("denied");
        setErrorMsg(t("widgets.mirror.denied"));
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setPermState("granted");
      setActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setErrorMsg(t("widgets.mirror.noDevice"));
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        setErrorMsg(t("widgets.mirror.busy"));
      } else {
        setPermState("denied");
        setErrorMsg(t("widgets.mirror.denied"));
      }
      setActive(false);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (active && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [active]);

  const tauriRuntime = isTauriRuntime();

  return (
    <div className="bnotch-widget-card" data-testid="mirror-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("widgets.mirror.title")}</span>
        {permState === "granted" ? (
          <button
            type="button"
            className="bnotch-chip-btn"
            disabled={busy}
            onClick={() => {
              if (active) stopCamera();
              else void requestOrStartCamera();
            }}
          >
            {active ? t("widgets.mirror.stopCamera") : t("widgets.mirror.startCamera")}
          </button>
        ) : null}
      </div>

      {active ? (
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="bnotch-mirror-video"
          aria-label="Webcam mirror preview"
        />
      ) : permState === "granted" ? (
        <div className="bnotch-peek-subtitle">Camera permission ready.</div>
      ) : (
        <div className="bnotch-timer-controls">
          <div className="bnotch-peek-subtitle">
            {errorMsg ?? t("widgets.mirror.permissionHint")}
          </div>
          <div className="bnotch-timer-actions">
            <button
              type="button"
              className="bnotch-chip-btn bnotch-chip-btn--primary"
              data-testid="mirror-request-btn"
              disabled={busy}
              onClick={() => void requestOrStartCamera()}
            >
              {t("widgets.mirror.requestAccess")}
            </button>
            {permState === "denied" && tauriRuntime ? (
              <button
                type="button"
                className="bnotch-chip-btn"
                data-testid="mirror-open-settings-btn"
                onClick={() => void openCameraSettings()}
              >
                {t("widgets.mirror.openSettings")}
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export default MirrorWidget;
