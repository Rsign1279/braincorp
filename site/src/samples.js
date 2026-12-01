let pending = null;

export function loadSamples() {
  if (!pending) {
    pending = fetch("/shelf-eval.json").then((res) => {
      if (!res.ok) throw new Error("Sample score file is missing.");
      return res.json();
    });
  }
  return pending;
}

export function evidenceForImage(image, query, taskSku, evidenceFromDetections) {
  const boxes = image.recorded?.[query] ?? (query === "cereal box" ? image.boxes : []);
  return evidenceFromDetections({
    detections: (boxes ?? []).map((box) => ({ box, score: null, label: "recorded" })),
    query,
    bayId: image.bayId,
    taskSku,
    source: "recorded-fallback",
  });
}
