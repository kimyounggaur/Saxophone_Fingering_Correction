import {
  FilesetResolver,
  HandLandmarker,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs";

export const HAND_CONNECTIONS = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

const HAND_FINGERS = {
  Left: {
    OCT: [1, 2, 3, 4],
    L1: [5, 6, 7, 8],
    L2: [9, 10, 11, 12],
    L3: [13, 14, 15, 16],
  },
  Right: {
    R1: [5, 6, 7, 8],
    R2: [9, 10, 11, 12],
    R3: [13, 14, 15, 16],
  },
};

function visualStatus(logicalId, comparison) {
  const item = comparison?.diffs?.find((diff) => diff.id === logicalId);
  if (!item) return "pending";
  if (item.action === "ok") return "match";
  if (item.action === "warn") return "warning";
  if (item.action === "pending") return "pending";
  return "mismatch";
}

function statusColor(status) {
  if (status === "match") return "#22c55e";
  if (status === "warning") return "#f59e0b";
  if (status === "mismatch") return "#ef4444";
  return "#94a3b8";
}

export async function startCamera(videoEl) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("이 브라우저는 카메라 API를 지원하지 않습니다.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: "user",
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });

  videoEl.srcObject = stream;
  await new Promise((resolve) => {
    if (videoEl.readyState >= 2) resolve();
    else videoEl.onloadedmetadata = resolve;
  });
  await videoEl.play();
  return stream;
}

export async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm",
  );

  return HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  });
}

export function detectHands(landmarker, videoEl) {
  if (!landmarker || videoEl.readyState < 2) return [];
  const result = landmarker.detectForVideo(videoEl, performance.now());
  return normalizeHands(result);
}

export function normalizeHands(result) {
  const landmarks = result?.landmarks || [];
  const handednesses = result?.handednesses || [];
  const worldLandmarks = result?.worldLandmarks || [];

  return landmarks.map((points, index) => {
    const primary = handednesses[index]?.[0] || {};
    return {
      landmarks: points,
      worldLandmarks: worldLandmarks[index] || [],
      handedness: primary.categoryName || "Unknown",
      score: primary.score ?? 0,
      index,
    };
  });
}

export function drawHandLandmarks(ctx, hands, width, height, comparison = null) {
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const hand of hands) {
    const points = hand.landmarks;
    const hue = hand.handedness === "Left" ? "#38bdf8" : "#f59e0b";

    ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
    ctx.lineWidth = Math.max(2, width / 430);
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = points[a];
      const pb = points[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo((1 - pa.x) * width, pa.y * height);
      ctx.lineTo((1 - pb.x) * width, pb.y * height);
      ctx.stroke();
    }

    const fingerMap = HAND_FINGERS[hand.handedness] || {};
    ctx.lineWidth = Math.max(4, width / 190);
    for (const [logicalId, indices] of Object.entries(fingerMap)) {
      const color = statusColor(visualStatus(logicalId, comparison));
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      for (let i = 0; i < indices.length - 1; i += 1) {
        const pa = points[indices[i]];
        const pb = points[indices[i + 1]];
        if (!pa || !pb) continue;
        ctx.beginPath();
        ctx.moveTo((1 - pa.x) * width, pa.y * height);
        ctx.lineTo((1 - pb.x) * width, pb.y * height);
        ctx.stroke();
      }
      const tip = points[indices.at(-1)];
      if (tip) {
        ctx.beginPath();
        ctx.arc((1 - tip.x) * width, tip.y * height, Math.max(6, width / 150), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = hue;
    for (const point of points) {
      ctx.beginPath();
      ctx.arc((1 - point.x) * width, point.y * height, Math.max(2.6, width / 300), 0, Math.PI * 2);
      ctx.fill();
    }

    const wrist = points[0];
    if (wrist) {
      const label = hand.handedness === "Left" ? "왼손" : hand.handedness === "Right" ? "오른손" : "손";
      const x = (1 - wrist.x) * width;
      const y = wrist.y * height;
      ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
      ctx.fillRect(x - 28, y - 32, 56, 23);
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.max(12, width / 62)}px Arial, "Malgun Gothic", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y - 20);
    }
  }

  ctx.restore();
}
