import React, { useLayoutEffect, useRef, useState, useEffect } from "react";
import {
  AbsoluteFill,
  Composition,
  Sequence,
  Img,
  Html5Audio,
  registerRoot,
  spring,
  staticFile,
  useCurrentFrame,
  getStaticFiles,
  delayRender,
  continueRender,
  cancelRender,
  getRemotionEnvironment,
} from "remotion";
import { launch, pitch, Beat } from "./timeline";
import { Panel, Capture, ramp } from "./panels";
import "./style.css";

function useFrameAudit(frame: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !getRemotionEnvironment().isRendering) return;
    const bounds = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.textContent?.trim()) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest("svg,style,script")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const field =
        parent.closest(".card,.main")?.getBoundingClientRect() ?? bounds;
      for (const r of range.getClientRects()) {
        if (
          r.left < Math.max(field.left, bounds.left) - 1 ||
          r.right > Math.min(field.right, bounds.right) + 1 ||
          r.top < Math.max(field.top, bounds.top) - 1 ||
          r.bottom > Math.min(field.bottom, bounds.bottom) + 1
        )
          throw Error(
            "Visible text exceeds layout at frame " +
              frame +
              ": " +
              node.textContent +
              " " +
              JSON.stringify({
                text: r.toJSON(),
                field: field.toJSON(),
                bounds: bounds.toJSON(),
              }),
          );
      }
    }
  }, [frame]);
  return ref;
}
function Scene({
  beat,
  film,
  index,
  total,
  chapter,
}: {
  beat: Beat;
  film: string;
  index: number;
  total: number;
  chapter: boolean;
}) {
  const frame = useCurrentFrame(),
    [seconds, view, section, title, support] = beat;
  const enter = spring({
    frame: Math.max(0, frame - (chapter ? 42 : 0)) + 1,
    fps: 30,
    config: { damping: 24, stiffness: 85 },
  });
  const ref = useFrameAudit(frame);
  const cta = view === "end" || view === "endproof";
  const card = chapter && frame < 42;
  const hero = view === "hook" || view === "end";
  const chapterTitle = section.split("  /")[0];
  return (
    <AbsoluteFill
      ref={ref}
      className="film"
      style={{ width: 1920, height: 1080 }}
    >
      <div className="top">
        <div className="brand">
          <Img src={staticFile("mark.svg")} />
          Pairwright
        </div>
        <div className="micro">SOLANA　/　HEDGED TRADING</div>
      </div>
      {card ? (
        <div style={{ position: "absolute", left: 90, top: 360 }}>
          <div className="tag">Pairwright　/　Product pitch</div>
          <h1 style={{ fontSize: 136, margin: "18px 0" }}>{chapterTitle}</h1>
          <p style={{ maxWidth: 1600 }}>{title.replace("\n", " ")}</p>
        </div>
      ) : view === "capture" ? (
        <Capture />
      ) : (
        <div className="main">
          <div style={{ transform: "translateY(" + (1 - enter) * 18 + "px)" }}>
            <div className="tag">{section}</div>
            <h1
              style={{
                fontSize: hero
                  ? 103
                  : view === "cross" || view === "split" || view === "risk"
                    ? 73
                    : 82,
              }}
            >
              {title}
            </h1>
            <p
              style={hero ? { fontSize: 43, color: "var(--text)" } : undefined}
            >
              {support}
            </p>
            {cta && (
              <div className="domain" style={{ marginTop: 42 }}>
                app.pairwright.xyz
              </div>
            )}
          </div>
          <div
            style={{
              transform:
                "translateY(" +
                (1 - enter) * 28 +
                "px) scale(" +
                (1 + 0.022 * ramp(frame, 0, seconds * 30)) +
                ")",
            }}
          >
            <Sequence from={chapter ? 42 : 0} layout="none">
              <Panel view={view} />
            </Sequence>
          </div>
        </div>
      )}
      <div className="foot">
        <span className="micro">
          {film === "launch" ? "PRODUCT FILM" : "PRODUCT PITCH"}　/　
          {section.split("  /").pop()?.toUpperCase()}
        </span>
        <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
          {Array.from({ length: total }, (_, i) => (
            <div
              key={i}
              style={{
                height: 4,
                width: i === index ? 55 : 18,
                background:
                  i === index
                    ? "linear-gradient(to right,#98bdff " +
                      (100 * frame) / (seconds * 30) +
                      "%,#39475b 0)"
                    : i < index
                      ? "#65758a"
                      : "#2b3541",
              }}
            />
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
}
function Film({ kind }: { kind: "launch" | "pitch" }) {
  const beats = kind === "launch" ? launch : pitch;
  let offset = 0;
  const [handle] = useState(() => delayRender("Pairwright fonts"));
  useEffect(() => {
    Promise.all([
      document.fonts.load("500 32px DM"),
      document.fonts.load("540 82px Geist"),
    ])
      .then(() => continueRender(handle))
      .catch(cancelRender);
  }, [handle]);
  const audio = "vo-" + kind + ".mp3";
  return (
    <>
      {beats.map((beat, i) => {
        const start = offset;
        offset += beat[0] * 30;
        const chapter =
          kind === "pitch" &&
          i > 0 &&
          beat[1] !== "end" &&
          beats[i - 1][2].split("  /")[0] !== beat[2].split("  /")[0];
        return (
          <Sequence
            key={start}
            from={start}
            durationInFrames={beat[0] * 30}
            name={beat[2]}
          >
            <Scene
              beat={beat}
              film={kind}
              index={i}
              total={beats.length}
              chapter={chapter}
            />
          </Sequence>
        );
      })}
      {getStaticFiles().some((f) => f.name === audio) && (
        <Html5Audio src={staticFile(audio)} />
      )}
    </>
  );
}
function Root() {
  return (
    <>
      {(["launch", "pitch"] as const).map((kind) => (
        <Composition
          key={kind}
          id={kind === "launch" ? "PairwrightLaunch" : "PairwrightPitch"}
          component={Film}
          defaultProps={{ kind }}
          width={1920}
          height={1080}
          fps={30}
          durationInFrames={(kind === "launch" ? launch : pitch).reduce(
            (t, b) => t + 30 * b[0],
            0,
          )}
        />
      ))}
    </>
  );
}
registerRoot(Root);
