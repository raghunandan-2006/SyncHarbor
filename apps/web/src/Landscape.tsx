import { useEffect, useRef } from "react";

// Fixed seed keeps the ridges, trees and reflections identical on every visit.
function paint(ctx: CanvasRenderingContext2D, dark: boolean) {
  let seed = 1234;
  function noise() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  const colors = dark
    ? [
        "#18333b",
        "#714f54",
        "#475364",
        "#30505b",
        "#20444b",
        "#102e37",
        "#081e28",
      ]
    : [
        "#dff0eb",
        "#ffedd2",
        "#becfc4",
        "#94b9ad",
        "#60978d",
        "#326e68",
        "#164e50",
      ];
  const sky = ctx.createLinearGradient(0, 0, 0, 200);
  sky.addColorStop(0, colors[0]!);
  sky.addColorStop(0.64, colors[1]!);
  sky.addColorStop(1, colors[0]!);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 860, 200);
  ctx.fillStyle = dark ? "#ffe5be" : "#ffb56f";
  ctx.beginPath();
  ctx.arc(538, 82, 37, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 85; i++) {
    ctx.fillStyle = "rgba(255,255,255,.23)";
    ctx.fillRect(
      noise() * 840,
      noise() * 110,
      dark ? 1 : noise() * 62,
      noise() * 2,
    );
  }
  function ridge(points: number[], color: string, trees: number) {
    const step = 860 / (points.length - 1);
    let jitter = 0;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 200);
    for (let x = 0; x < 860; x++) {
      const index = Math.floor(x / step);
      jitter = jitter * 0.9 + noise() * 2 - 1;
      const y =
        points[index]! +
        (points[index + 1]! - points[index]!) * (x / step - index) +
        jitter;
      ctx.lineTo(x, y);
      if (trees && noise() < 0.26) {
        const size = noise() * trees * (1 - y / 205);
        ctx.lineTo(x + size * 0.15, y - size);
        ctx.lineTo(x + size * 0.3, y);
      }
    }
    ctx.lineTo(860, 200);
    ctx.fill();
  }
  ridge(
    [120, 90, 105, 72, 85, 55, 76, 96, 110, 84, 61, 90, 51, 66, 41],
    colors[2]!,
    0,
  );
  ridge(
    [88, 105, 68, 82, 103, 78, 94, 122, 112, 108, 82, 69, 62, 55, 38],
    colors[3]!,
    0,
  );
  ridge(
    [60, 90, 77, 103, 97, 121, 134, 140, 137, 128, 112, 97, 91, 71, 80],
    colors[4]!,
    10,
  );
  ctx.fillStyle = sky;
  ctx.fillRect(0, 138, 860, 62);
  for (let i = 0; i < 460; i++) {
    const x = noise() * 860;
    ctx.fillStyle = Math.abs(x - 525) < noise() * 68 ? "#fff1c9" : colors[4]!;
    ctx.globalAlpha = 0.08 + noise() * 0.4;
    ctx.fillRect(x, 138 + noise() * 62, noise() * 42, noise() * 1.7);
  }
  ctx.globalAlpha = 1;
  ridge(
    [60, 78, 75, 91, 115, 128, 151, 162, 220, 230, 163, 139, 120, 94, 54],
    colors[5]!,
    40,
  );
  ridge(
    [55, 83, 78, 112, 128, 159, 202, 241, 250, 233, 211, 178, 156, 122, 75],
    colors[6]!,
    68,
  );
  ctx.strokeStyle = colors[6]!;
  ctx.lineWidth = 1.6;
  for (const [x, y] of [
    [406, 51],
    [438, 40],
    [455, 59],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 2);
    ctx.quadraticCurveTo(x - 2, y - 2, x, y + 2);
    ctx.quadraticCurveTo(x + 3, y - 3, x + 7, y - 4);
    ctx.stroke();
  }
}
export function Landscape() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const draw = () =>
      paint(
        ctx,
        getComputedStyle(document.documentElement).colorScheme === "dark",
      );
    const observer = new MutationObserver(draw);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", draw);
    draw();
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", draw);
    };
  }, []);
  return <canvas aria-hidden="true" width="1720" height="400" ref={ref} />;
}
