import base64, csv, io, json, os, sqlite3
from datetime import datetime
from pathlib import Path
import cv2, numpy as np
from flask import Flask, Response, abort, jsonify, render_template, request, send_file

BASE = Path(__file__).parent
CLASSES = ["angry", "disgust", "fear", "happy", "sad", "surprise", "neutral"]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp"}
DB, MODEL = BASE / "history.db", BASE / "model" / "fer.keras"
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024
face_finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

model = None
if MODEL.exists():
    from tensorflow.keras.models import load_model
    model = load_model(MODEL)

def query(sql, args=()):
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    with con:
        rows = [dict(r) for r in con.execute(sql, args)]
    con.close()
    return rows

query("""CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, time TEXT,
         expression TEXT, confidence REAL, method TEXT, session TEXT, demo INTEGER)""")

@app.before_request
def guard():
    # Custom header blocks cross-site form posts
    if request.method in ("POST", "DELETE") and request.headers.get("X-App") != "fer":
        abort(403)

@app.get("/")
def home():
    return render_template("index.html")

@app.get("/api/model")
def model_info():
    log_path = BASE / "model" / "training_log.csv"
    history = []
    if log_path.exists():
        with log_path.open(newline="", encoding="utf-8") as source:
            for row in csv.DictReader(source):
                parsed = {}
                for key, value in row.items():
                    try:
                        parsed[key] = float(value)
                    except (TypeError, ValueError):
                        continue
                if parsed:
                    history.append(parsed)
    return jsonify(
        available=MODEL.is_file(),
        loaded=model is not None,
        size_bytes=MODEL.stat().st_size if MODEL.is_file() else 0,
        input_shape=list(model.input_shape) if model is not None else None,
        output_shape=list(model.output_shape) if model is not None else None,
        parameters=int(model.count_params()) if model is not None else 0,
        classes=CLASSES,
        training_history=history[-12:],
        training_epochs=len(history),
    )

@app.post("/api/predict")
def predict():
    if model is None:
        return jsonify(error="The trained FER model is unavailable. Place model/fer.keras in the model directory and restart the application."), 503
    f = request.files.get("image")
    if not f or not f.filename.lower().endswith((".jpg", ".jpeg", ".png")):
        return jsonify(error="Choose a JPG, JPEG or PNG image."), 400
    # Decoded in memory only: uploads are never written to disk
    img = cv2.imdecode(np.frombuffer(f.read(), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return jsonify(error="That file is not a readable image."), 400
    scale = min(1, 960 / max(img.shape[:2]))
    img = cv2.resize(img, None, fx=scale, fy=scale)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = face_finder.detectMultiScale(gray, 1.2, 5, minSize=(48, 48))
    method = "webcam" if request.form.get("method") == "webcam" else "upload"
    try:
        threshold = float(request.form.get("threshold", 0))
    except ValueError:
        threshold = 0
    results = []
    for x, y, w, h in faces:
        crop = cv2.resize(gray[y:y+h, x:x+w], (48, 48)).astype("float32")
        probs = model.predict(crop[None, ..., None], verbose=0)[0]
        i = int(probs.argmax())
        conf = float(probs[i]) * 100
        label = CLASSES[i] if conf >= threshold else "uncertain"
        tag = f"{label} {conf:.0f}%"
        cv2.rectangle(img, (x, y), (x+w, y+h), (255, 140, 30), 2)
        cv2.putText(img, tag, (x, max(y-8, 18)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 140, 30), 2)
        results.append({"label": label, "confidence": conf,
                        "probs": {c: float(v) * 100 for c, v in zip(CLASSES, probs)}})
        if request.form.get("save") == "1" and label != "uncertain":
            query("INSERT INTO history(time,expression,confidence,method,session,demo) VALUES(?,?,?,?,?,?)",
                  (datetime.now().isoformat(sep=" ", timespec="seconds"), label, conf, method,
                   request.form.get("session", "")[:40], 0))
    jpg = base64.b64encode(cv2.imencode(".jpg", img)[1]).decode()
    return jsonify(image="data:image/jpeg;base64," + jpg, faces=results, demo=False)

@app.get("/api/dashboard")
def dashboard():
    real = query("""SELECT COUNT(*) total, COUNT(DISTINCT session) sessions,
                    COALESCE(SUM(method='upload'),0) uploads FROM history WHERE demo=0""")[0]
    by = query("SELECT expression, COUNT(*) n FROM history WHERE demo=0 GROUP BY expression")
    data = {s: {c: sum(1 for f in (BASE / "dataset" / s / c).glob("*")
                       if f.is_file() and f.suffix.lower() in IMAGE_EXTENSIONS)
                for c in CLASSES}
            for s in ("train", "test")}
    mp = BASE / "model" / "metrics.json"
    return jsonify(stats=real, expressions={r["expression"]: r["n"] for r in by}, dataset=data,
                   metrics=json.loads(mp.read_text()) if mp.exists() else None)

def filtered():
    return query("""SELECT * FROM history
                    WHERE (?='' OR expression=?)
                      AND (time LIKE ? OR method LIKE ?)
                      AND (?='' OR date(time)>=date(?))
                      AND (?='' OR date(time)<=date(?))
                    ORDER BY id DESC""",
                 (request.args.get("expression", ""),) * 2 +
                 (f"%{request.args.get('q', '')}%",) * 2 +
                 (request.args.get("from", ""),) * 2 +
                 (request.args.get("to", ""),) * 2)

@app.get("/api/history")
def history():
    return jsonify(filtered())

@app.delete("/api/history/<int:row>")
def delete(row):
    query("DELETE FROM history WHERE id=?", (row,))
    return jsonify(ok=True)

@app.get("/report.csv")
def report():
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["id", "time", "expression", "confidence", "method", "demo"])
    for r in filtered():
        w.writerow([r[k] for k in ("id", "time", "expression", "confidence", "method", "demo")])
    return Response(out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=report.csv"})

@app.get("/history.png")
def graph():
    p = BASE / "model" / "history.png"
    return send_file(p) if p.exists() else abort(404)

@app.errorhandler(413)
def too_big(_):
    return jsonify(error="Image is larger than 5 MB."), 413

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)
