const $ = id => document.getElementById(id);
const CLASSES = ["angry", "disgust", "fear", "happy", "sad", "surprise", "neutral"];
const COLORS = ["#ff7284", "#b58aff", "#8a85ff", "#ffbd68", "#5b9bff", "#4ed5e9", "#58d5a4"];
const EMOJI = {angry:"◉", disgust:"◌", fear:"◈", happy:"☼", sad:"◒", surprise:"✦", neutral:"○"};
const TITLES = {home:"Dashboard", live:"Live Camera", upload:"Image Upload", dataset:"Dataset Management", model:"Model Management", history:"Recognition History", analytics:"Analytics & Reports", settings:"Settings", help:"Help & Support"};
const head = {"X-App":"fer"};
const state = {history:[], allHistory:[], page:1, perPage:8, model:null, dashboard:null, resultUrl:null};
let stream = null, run = 0, toastTimer;

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function say(message, kind) {
  const el = $("msg");
  clearTimeout(toastTimer);
  el.textContent = message || "";
  el.className = "toast" + (kind ? " " + kind : "");
  if (message) toastTimer = setTimeout(() => { el.textContent = ""; el.className = "toast"; }, 5000);
}
async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed (" + response.status + ")");
  return data;
}
const fmt = value => Number(value || 0).toLocaleString();
const titleCase = value => String(value || "").replace(/\b\w/g, letter => letter.toUpperCase());
function setTheme(theme) {
  const light = theme === "light";
  document.body.classList.toggle("light-theme", light);
  $("darkMode").classList.toggle("selected", !light);
  $("lightMode").classList.toggle("selected", light);
  localStorage.setItem("emotia-theme", light ? "light" : "dark");
  drawDashboardCharts();
}
function setCollapsed(collapsed) {
  document.body.classList.toggle("nav-collapsed", collapsed);
  localStorage.setItem("emotia-collapsed", collapsed ? "1" : "0");
  $("collapseNav").setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
}
function setThreshold(value) {
  const threshold = Math.max(0, Math.min(100, Number(value) || 0));
  $("th").value = threshold;
  $("thresholdValue").textContent = threshold;
  $("settingThreshold").value = threshold;
  localStorage.setItem("emotia-threshold", threshold);
}

function metricCard(label, value, note, icon, color) {
  return `<article class="metric-card" style="--metric-color:${color}"><div class="metric-top"><span>${escapeHtml(label)}</span><span class="metric-icon">${icon}</span></div><div class="metric-value">${escapeHtml(value)}</div><small class="metric-note">${escapeHtml(note)}</small></article>`;
}
function drawDonut(canvas, values) {
  if (!canvas) return;
  const width = canvas.clientWidth || 154, height = canvas.clientHeight || 154;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio; canvas.height = height * ratio;
  const ctx = canvas.getContext("2d"); ctx.scale(ratio, ratio); ctx.clearRect(0, 0, width, height);
  const total = CLASSES.reduce((sum, c) => sum + (Number(values[c]) || 0), 0);
  const radius = Math.min(width, height) * .43;
  ctx.lineWidth = 13; ctx.lineCap = "round";
  ctx.beginPath(); ctx.strokeStyle = document.body.classList.contains("light-theme") ? "#e8edf6" : "#25314a";
  ctx.arc(width/2, height/2, radius, 0, Math.PI*2); ctx.stroke();
  if (!total) return;
  let start = -Math.PI/2;
  CLASSES.forEach((c, index) => {
    const amount = Number(values[c]) || 0;
    if (!amount) return;
    const end = start + amount/total*Math.PI*2;
    ctx.beginPath(); ctx.strokeStyle = COLORS[index]; ctx.arc(width/2, height/2, radius, start, end-.025); ctx.stroke();
    start = end;
  });
}
function drawActivity(canvas, history) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect(), width = rect.width || 400, height = rect.height || 190;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width*ratio; canvas.height = height*ratio;
  const ctx = canvas.getContext("2d"); ctx.scale(ratio, ratio); ctx.clearRect(0,0,width,height);
  const days = [];
  for (let i=6; i>=0; i--) { const date = new Date(); date.setHours(0,0,0,0); date.setDate(date.getDate()-i); days.push(date); }
  const values = days.map(date => {
    const key = [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
    return history.filter(item => String(item.time || "").slice(0,10) === key).length;
  });
  const max = Math.max(1, ...values), pad = {left:26, right:9, top:13, bottom:25};
  const plotW = width-pad.left-pad.right, plotH = height-pad.top-pad.bottom;
  ctx.font = "9px Inter, sans-serif"; ctx.textBaseline = "middle";
  for (let line=0; line<4; line++) {
    const y = pad.top + plotH*line/3;
    ctx.beginPath(); ctx.strokeStyle = document.body.classList.contains("light-theme") ? "#e8edf4" : "rgba(143,161,196,.12)";
    ctx.moveTo(pad.left,y); ctx.lineTo(width-pad.right,y); ctx.stroke();
    ctx.fillStyle = "#7e8ba5"; ctx.textAlign = "right"; ctx.fillText(String(Math.ceil(max*(3-line)/3)), pad.left-7, y);
  }
  const points = values.map((value,i) => ({x:pad.left+(plotW/(values.length-1))*i,y:pad.top+plotH-(value/max)*plotH}));
  const gradient = ctx.createLinearGradient(0,pad.top,0,height-pad.bottom);
  gradient.addColorStop(0,"rgba(96,130,255,.24)"); gradient.addColorStop(1,"rgba(96,130,255,0)");
  ctx.beginPath(); ctx.moveTo(points[0].x,height-pad.bottom); points.forEach(point=>ctx.lineTo(point.x,point.y)); ctx.lineTo(points[points.length-1].x,height-pad.bottom); ctx.closePath(); ctx.fillStyle=gradient; ctx.fill();
  ctx.beginPath(); points.forEach((point,i)=>i ? ctx.lineTo(point.x,point.y) : ctx.moveTo(point.x,point.y));
  ctx.strokeStyle="#789aff"; ctx.lineWidth=2; ctx.stroke();
  points.forEach(point=>{ctx.beginPath();ctx.fillStyle="#819fff";ctx.arc(point.x,point.y,3,0,Math.PI*2);ctx.fill();});
  days.forEach((date,i)=>{ctx.fillStyle="#8290aa";ctx.textAlign="center";ctx.fillText(date.toLocaleDateString(undefined,{weekday:"short"}),points[i].x,height-9);});
}
function drawDashboardCharts() {
  if (!state.dashboard) return;
  drawDonut($("emotionChart"), state.dashboard.expressions);
  drawActivity($("activityChart"), state.allHistory.filter(row => !Number(row.demo)));
}
function legendMarkup(distribution) {
  return CLASSES.map((c,i)=>`<div class="legend-item"><i class="legend-dot" style="background:${COLORS[i]}"></i><span>${titleCase(c)}</span><b>${fmt(distribution[c])}</b></div>`).join("");
}
function emotionRows(distribution) {
  const total = Object.values(distribution).reduce((sum,value)=>sum+(Number(value)||0),0);
  return CLASSES.map((c,i)=>`<div><div class="analytics-emotion-head"><span>${titleCase(c)}</span><span>${fmt(distribution[c])} · ${total ? ((distribution[c]||0)/total*100).toFixed(1) : "0.0"}%</span></div><div class="probability-track"><div class="probability-fill" style="width:${total ? (distribution[c]||0)/total*100 : 0}%;background:${COLORS[i]}"></div></div></div>`).join("");
}
function renderRecent(history) {
  const records = history.filter(row => !Number(row.demo)).slice(0,5);
  $("recentRows").innerHTML = records.length ? records.map(row => {
    const i = Math.max(0, CLASSES.indexOf(row.expression));
    return `<div class="recent-item"><span class="emotion-badge" style="color:${COLORS[i]}">${EMOJI[row.expression]||"◈"}</span><span class="recent-emotion">${escapeHtml(row.expression)}</span><span class="recent-meta">${escapeHtml(row.method)} · ${escapeHtml(row.time)}</span><span class="confidence-value">${Number(row.confidence).toFixed(1)}%</span></div>`;
  }).join("") : `<div class="empty-state compact"><span>◷</span><b>No recognitions yet</b><p>Real model results will appear here after analysis.</p></div>`;
}
function renderDashboard(data, modelInfo, history) {
  state.dashboard = data; state.model = modelInfo; state.allHistory = history;
  const trainCount = Object.values(data.dataset.train).reduce((a,b)=>a+b,0);
  const testCount = Object.values(data.dataset.test).reduce((a,b)=>a+b,0);
  const metrics = data.metrics;
  $("stats").innerHTML =
    metricCard("Total sessions",fmt(data.stats.sessions),"Unique real recognition sessions","◷","#a17bff")+
    metricCard("Recognitions",fmt(data.stats.total),"Saved real model predictions","⌖","#5b8cff")+
    metricCard("Dataset images",fmt(trainCount+testCount),"Training and test images","▤","#4ed5e9")+
    metricCard("Test accuracy",metrics ? (metrics.accuracy*100).toFixed(1)+"%" : "Not evaluated",metrics ? `Test loss ${(metrics.loss || 0).toFixed(3)}` : "No evaluation metrics found","⌘","#42d6a0");
  $("emotionTotal").textContent = fmt(data.stats.total);
  $("emotionLegend").innerHTML = legendMarkup(data.expressions);
  renderRecent(history);
  const loaded = modelInfo && modelInfo.loaded;
  $("systemStatus").textContent = loaded ? "Model operational" : "Model unavailable";
  $("modelPageStatus").textContent = loaded ? "Model loaded" : "Model unavailable";
  $("healthTitle").textContent = loaded ? "All systems operational" : "Trained model unavailable";
  $("healthDescription").textContent = loaded ? "Live inference is using the trained FER classifier" : "Check model/fer.keras and restart the Flask application";
  $("healthDetails").innerHTML = `<span>Test accuracy</span><b>${metrics ? (metrics.accuracy*100).toFixed(2)+"%" : "Not available"}</b><span>Model parameters</span><b>${loaded ? fmt(modelInfo.parameters) : "Not loaded"}</b><span>Dataset inventory</span><b>${fmt(trainCount+testCount)} images</b>`;
  const available = $("systemStatus").parentElement;
  available.classList.toggle("offline",!loaded);
  $("healthTitle").parentElement.parentElement.style.borderColor = loaded ? "rgba(66,214,160,.15)" : "rgba(255,114,132,.2)";
  $("healthTitle").parentElement.parentElement.querySelector(".health-check").textContent = loaded ? "✓" : "!";
  drawDashboardCharts();
}

function renderDataset() {
  if (!state.dashboard) return;
  const train = state.dashboard.dataset.train, test = state.dashboard.dataset.test;
  const trainTotal = Object.values(train).reduce((a,b)=>a+b,0), testTotal = Object.values(test).reduce((a,b)=>a+b,0);
  $("datasetTotals").innerHTML = metricCard("Training images",fmt(trainTotal),"Images available for model training","▤","#5b8cff")+
    metricCard("Test images",fmt(testTotal),"Images reserved for model evaluation","◉","#a17bff")+
    metricCard("Total dataset",fmt(trainTotal+testTotal),"Counted supported image files","▦","#4ed5e9");
  $("datasetTable").innerHTML = `<div class="history-table-wrap"><table class="data-table"><thead><tr><th>Emotion class</th><th>Training images</th><th>Test images</th><th>Total</th><th>Train / test</th></tr></thead><tbody>${CLASSES.map((c,i)=>`<tr><td class="emotion-cell"><i class="legend-dot" style="background:${COLORS[i]}"></i>${c}</td><td class="count-cell">${fmt(train[c])}</td><td class="count-cell">${fmt(test[c])}</td><td class="count-cell">${fmt(train[c]+test[c])}</td><td>${train[c]+test[c] ? (train[c]/(train[c]+test[c])*100).toFixed(0)+" / "+(test[c]/(train[c]+test[c])*100).toFixed(0)+"%" : "—"}</td></tr>`).join("")}<tr><td class="emotion-cell">All classes</td><td>${fmt(trainTotal)}</td><td>${fmt(testTotal)}</td><td>${fmt(trainTotal+testTotal)}</td><td>${trainTotal+testTotal ? (trainTotal/(trainTotal+testTotal)*100).toFixed(0)+" / "+(testTotal/(trainTotal+testTotal)*100).toFixed(0)+"%" : "—"}</td></tr></tbody></table></div>`;
}
function renderModel() {
  const info = state.model, metrics = state.dashboard && state.dashboard.metrics;
  if (!info) return;
  const shape = info.input_shape ? info.input_shape.map(d=>d == null ? "·" : d).join(" × ") : "—";
  const size = info.size_bytes ? (info.size_bytes/1024/1024).toFixed(1)+" MB" : "Unavailable";
  $("modelSummary").innerHTML =
    `<article class="model-info-card"><span>Model status</span><b>${info.loaded ? "● Operational" : "Unavailable"}</b><small>${info.loaded ? "Loaded into the inference service" : "Model file is not loaded"}</small></article>`+
    `<article class="model-info-card"><span>Test accuracy</span><b>${metrics ? (metrics.accuracy*100).toFixed(2)+"%" : "Not evaluated"}</b><small>${metrics ? "FER2013 held-out test set" : "Evaluation metrics unavailable"}</small></article>`+
    `<article class="model-info-card"><span>Model weights</span><b>${size}</b><small>model/fer.keras</small></article>`+
    `<article class="model-info-card"><span>Input shape</span><b>${escapeHtml(shape)}</b><small>${fmt(info.parameters)} trainable parameters</small></article>`;
  const history = info.training_history || [];
  $("trainingHistory").innerHTML = history.length ? `<table class="data-table"><thead><tr><th>Epoch</th><th>Train acc.</th><th>Val. acc.</th><th>Train loss</th><th>Val. loss</th></tr></thead><tbody>${history.slice().reverse().map(row=>`<tr><td>${Math.round(row.epoch+1)}</td><td>${(row.accuracy*100).toFixed(1)}%</td><td>${(row.val_accuracy*100).toFixed(1)}%</td><td>${row.loss.toFixed(3)}</td><td>${row.val_loss.toFixed(3)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty-state compact"><b>No training log found</b><p>Run the existing train.py script to create training history.</p></div>`;
  $("confusionMatrix").innerHTML = metrics ? `<div class="history-table-wrap"><table class="data-table confusion-table"><thead><tr><th>Actual \\ Predicted</th>${CLASSES.map(c=>`<th>${c}</th>`).join("")}</tr></thead><tbody>${metrics.matrix.map((row,i)=>`<tr><td class="emotion-cell">${CLASSES[i]}</td>${row.map((value,j)=>`<td class="${i===j?"matrix-diagonal":""}">${fmt(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : `<div class="empty-state compact"><b>No evaluation metrics available</b><p>Train and evaluate the model to generate a confusion matrix.</p></div>`;
  $("trainingGraph").onerror = () => { $("trainingGraph").style.display = "none"; };
}
async function loadDashboard() {
  const [data, modelInfo, history] = await Promise.all([api("/api/dashboard"),api("/api/model"),api("/api/history")]);
  renderDashboard(data,modelInfo,history);
  renderDataset();
  renderModel();
  renderAnalytics();
}

function probabilityMarkup(face) {
  return CLASSES.map((c,i)=>`<div class="probability-row"><span>${titleCase(c)}</span><div class="probability-track"><div class="probability-fill" style="width:${Math.max(0,Math.min(100,Number(face.probs[c])||0))}%;background:${COLORS[i]}"></div></div><strong>${Number(face.probs[c]||0).toFixed(1)}%</strong></div>`).join("");
}
function showResult(data, imageId, boxId, kind) {
  const image = $(imageId);
  image.src = data.image;
  if (kind === "upload") image.classList.add("visible");
  if (kind === "camera") image.style.display = "block";
  const faces = data.faces || [];
  $(boxId).innerHTML = faces.length ? faces.map((face,index)=>{
    const known = CLASSES.includes(face.label), label = known ? titleCase(face.label) : "Uncertain";
    return `<article class="face-result"><div class="face-result-head"><div><b>${kind==="camera" ? `Face ${index+1}` : "Detected face"} · ${escapeHtml(label)}</b><small>${known ? "Expression classification" : "Below the confidence threshold"}</small></div><span>${Number(face.confidence).toFixed(1)}%</span></div>${probabilityMarkup(face)}</article>`;
  }).join("") : `<div class="empty-state compact"><span>⌖</span><b>No face detected</b><p>Try a clear, front-facing image with good lighting.</p></div>`;
  if (kind === "upload") {
    state.resultUrl = data.image;
    $("downloadResult").disabled = false;
  }
}
async function predict(blob,name,method,save,session) {
  const form = new FormData();
  form.append("image",blob,name); form.append("method",method); form.append("save",save ? 1 : 0);
  form.append("session",session); form.append("threshold",$("th").value);
  return api("/api/predict",{method:"POST",headers:head,body:form});
}

function buildHistoryQuery() {
  const params = new URLSearchParams({q:$("q").value,expression:$("filter").value});
  if ($("fromDate").value) params.set("from",$("fromDate").value);
  if ($("toDate").value) params.set("to",$("toDate").value);
  return params;
}
function updateExportLinks() {
  const query = buildHistoryQuery().toString();
  $("csv").href = "/report.csv?"+query;
  $("analyticsCsv").href = "/report.csv";
}
async function loadHistory() {
  updateExportLinks();
  const params = buildHistoryQuery();
  state.history = await api("/api/history?"+params.toString());
  state.page = Math.max(1,Math.min(state.page,Math.ceil(state.history.length/state.perPage)||1));
  renderHistory();
}
function renderHistory() {
  const history = state.history, start = (state.page-1)*state.perPage, shown = history.slice(start,start+state.perPage);
  $("historyCount").textContent = `${fmt(history.length)} records`;
  $("rows").innerHTML = history.length ? `<table class="history-table"><thead><tr><th>Expression</th><th>Confidence</th><th>Method</th><th>Date &amp; time</th><th>Session</th><th>Actions</th></tr></thead><tbody>${shown.map(row=>`<tr><td><span class="emotion-tag"><i class="legend-dot" style="background:${COLORS[Math.max(0,CLASSES.indexOf(row.expression))]}"></i>${escapeHtml(row.expression)}${Number(row.demo) ? " · demo" : ""}</span></td><td>${Number(row.confidence).toFixed(1)}%</td><td>${escapeHtml(row.method)}</td><td>${escapeHtml(row.time)}</td><td>${escapeHtml(row.session || "—")}</td><td><div class="row-actions"><button class="row-action" type="button" data-view="${Number(row.id)}">Details</button><button class="row-action delete" type="button" data-delete="${Number(row.id)}" aria-label="Delete recognition ${Number(row.id)}">Delete</button></div></td></tr>`).join("")}</tbody></table>` : `<div class="empty-state"><span>◷</span><b>No matching records</b><p>Try a different date range, search term, or emotion filter.</p></div>`;
  const pages = Math.ceil(history.length/state.perPage);
  $("pagination").innerHTML = pages > 1 ? `<button type="button" data-page="${state.page-1}" ${state.page===1?"disabled":""} aria-label="Previous page">‹</button><span>Page ${state.page} of ${pages}</span><button type="button" data-page="${state.page+1}" ${state.page===pages?"disabled":""} aria-label="Next page">›</button>` : history.length ? `<span>Showing ${start+1}–${Math.min(start+state.perPage,history.length)} of ${history.length}</span>` : "";
}
function renderAnalytics() {
  if (!state.dashboard) return;
  const real = (state.allHistory||[]).filter(row=>!Number(row.demo));
  const distribution = Object.fromEntries(CLASSES.map(c=>[c,0]));
  real.forEach(row=>{ if (Object.prototype.hasOwnProperty.call(distribution,row.expression)) distribution[row.expression]++; });
  const uploadCount = real.filter(row=>row.method==="upload").length;
  const avg = real.length ? real.reduce((sum,row)=>sum+Number(row.confidence||0),0)/real.length : 0;
  $("analyticsStats").innerHTML = metricCard("Total real predictions",fmt(real.length),"Saved results from trained model","⌖","#5b8cff")+
    metricCard("Image uploads",fmt(uploadCount),"Saved upload recognitions","⇧","#a17bff")+
    metricCard("Camera recognitions",fmt(real.length-uploadCount),"Saved live camera results","◉","#4ed5e9")+
    metricCard("Average confidence",real.length ? avg.toFixed(1)+"%" : "—","Across saved real predictions","◌","#42d6a0");
  $("analyticsEmotions").innerHTML = real.length ? emotionRows(distribution) : `<div class="empty-state compact"><b>No recognition data yet</b><p>Your real saved predictions will appear here.</p></div>`;
  drawActivity($("analyticsActivity"),real);
}
function activateRoute() {
  const id = TITLES[location.hash.slice(1)] ? location.hash.slice(1) : "home";
  document.querySelectorAll(".page-section").forEach(section=>section.classList.toggle("on",section.id===id));
  document.querySelectorAll(".nav-link").forEach(link=>link.classList.toggle("on",link.hash==="#"+id));
  $("pageTitle").textContent = TITLES[id];
  document.body.classList.remove("mobile-nav-open");
  say("");
  if (id==="history") { state.page=1; loadHistory().catch(error=>say(error.message,"error")); }
  else if (id==="analytics") api("/api/history").then(history=>{state.allHistory=history;renderAnalytics();}).catch(error=>say(error.message,"error"));
}

async function startCamera() {
  stopCamera();
  const mine = run, session = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
  try {
    const id = $("camera").value;
    const nextStream = await navigator.mediaDevices.getUserMedia({video:id ? {deviceId:{exact:id}} : true});
    if (mine!==run) { nextStream.getTracks().forEach(track=>track.stop()); return; }
    stream = nextStream;
    $("video").srcObject = stream;
    $("video").classList.add("camera-visible");
    $("cameraPlaceholder").style.display="none";
    $("status").textContent="Camera starting";
    document.querySelector(".camera-live").classList.add("active");
    await $("video").play();
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==="videoinput");
    const activeId = stream.getVideoTracks()[0].getSettings().deviceId;
    $("camera").replaceChildren(new Option("Default camera",""),...devices.map((device,index)=>new Option(device.label||`Camera ${index+1}`,device.deviceId)));
    if (activeId) $("camera").value=activeId;
    const canvas = document.createElement("canvas"); let frame=0;
    while (mine===run && stream) {
      if ($("video").videoWidth) {
        canvas.width=$("video").videoWidth; canvas.height=$("video").videoHeight;
        canvas.getContext("2d").drawImage($("video"),0,0);
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.8));
        if (!blob) throw new Error("Could not capture a camera frame.");
        const result=await predict(blob,"frame.jpg","webcam",frame++%5===0,session);
        if (mine!==run) break;
        showResult(result,"liveOut","liveProbs","camera");
        $("status").textContent=result.faces.length ? "Recognizing expressions" : "Looking for a face";
      }
      await new Promise(resolve=>setTimeout(resolve,650));
    }
  } catch (error) {
    stopCamera();
    say("Camera error: "+error.message,"error");
  }
}
function stopCamera() {
  run++;
  if (stream) stream.getTracks().forEach(track=>track.stop());
  stream=null;
  if ($("video")) { $("video").srcObject=null; $("video").classList.remove("camera-visible"); }
  if ($("liveOut")) $("liveOut").style.display="none";
  if ($("cameraPlaceholder")) $("cameraPlaceholder").style.display="";
  if ($("status")) $("status").textContent="Camera off";
  const indicator=document.querySelector(".camera-live");
  if (indicator) indicator.classList.remove("active");
}

function selectUpload(file) {
  if (!file) return;
  if (!["image/jpeg","image/png"].includes(file.type) || file.size>5*1024*1024) {
    say(file.size>5*1024*1024 ? "Image must be 5 MB or smaller." : "Choose a JPG or PNG image.","error");
    return;
  }
  $("previewImage").src=URL.createObjectURL(file);
  $("previewImage").classList.add("visible");
  $("uploadEmpty").style.display="none";
  $("dropZone").classList.add("has-image");
  $("fileLabel").textContent=file.name;
  $("send").disabled=false;
  $("upOut").classList.remove("visible");
  $("upProbs").innerHTML=`<div class="empty-state"><span>◈</span><b>Ready to analyze</b><p>Select Analyze image to run the trained model.</p></div>`;
  $("downloadResult").disabled=true;
  state.resultUrl=null;
}
async function submitImage() {
  const file=$("file").files[0];
  if (!file) return say("Choose an image first.","error");
  $("send").disabled=true; $("send").textContent="Analyzing…";
  say("Detecting faces and running the trained model…");
  try {
    const result=await predict(file,file.name,"upload",true,(window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Date.now()));
    showResult(result,"upOut","upProbs","upload");
    say(result.faces.length ? "Analysis complete. Real model results saved to recognition history." : "No face was detected; no recognition was saved.",result.faces.length?"success":"");
    if (state.dashboard) loadDashboard().catch(()=>{});
  } catch (error) { say(error.message,"error"); }
  finally { $("send").disabled=false; $("send").innerHTML='Analyze image <span>→</span>'; }
}
function exportPdf() {
  window.print();
}

document.querySelectorAll(".nav-link").forEach(link=>link.addEventListener("click",()=>document.body.classList.remove("mobile-nav-open")));
$("collapseNav").addEventListener("click",()=>setCollapsed(!document.body.classList.contains("nav-collapsed")));
$("settingCollapse").addEventListener("click",()=>{setCollapsed(!document.body.classList.contains("nav-collapsed"));$("settingCollapse").textContent=document.body.classList.contains("nav-collapsed")?"Expand sidebar":"Collapse sidebar";});
$("mobileMenu").addEventListener("click",()=>document.body.classList.add("mobile-nav-open"));
$("mobileScrim").addEventListener("click",()=>document.body.classList.remove("mobile-nav-open"));
$("themeToggle").addEventListener("click",()=>setTheme(document.body.classList.contains("light-theme")?"dark":"light"));
$("darkMode").addEventListener("click",()=>setTheme("dark"));
$("lightMode").addEventListener("click",()=>setTheme("light"));
$("th").addEventListener("input",event=>setThreshold(event.target.value));
$("settingThreshold").addEventListener("change",event=>{setThreshold(event.target.value);say("Confidence threshold saved.","success");});
$("start").addEventListener("click",()=>startCamera());
$("stop").addEventListener("click",stopCamera);
$("camera").addEventListener("change",()=>{if(stream) startCamera();});
$("send").addEventListener("click",submitImage);
$("downloadResult").addEventListener("click",()=>{if(!state.resultUrl)return;const link=document.createElement("a");link.href=state.resultUrl;link.download="emotia-analysis.jpg";link.click();});
$("dropZone").addEventListener("click",event=>{if(event.target!==$("file"))$("file").click();});
$("dropZone").addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();$("file").click();}});
$("file").addEventListener("change",event=>selectUpload(event.target.files[0]));
$("dropZone").addEventListener("dragover",event=>{event.preventDefault();$("dropZone").classList.add("dragover");});
$("dropZone").addEventListener("dragleave",()=> $("dropZone").classList.remove("dragover"));
$("dropZone").addEventListener("drop",event=>{event.preventDefault();$("dropZone").classList.remove("dragover");const file=event.dataTransfer.files[0];if(file){const transfer=new DataTransfer();transfer.items.add(file);$("file").files=transfer.files;selectUpload(file);}});
let historyDebounce;
["q","filter","fromDate","toDate"].forEach(id=>$(id).addEventListener(id==="q"?"input":"change",()=>{clearTimeout(historyDebounce);historyDebounce=setTimeout(()=>{state.page=1;loadHistory().catch(error=>say(error.message,"error"));},id==="q"?250:0);}));
$("rows").addEventListener("click",async event=>{
  const view=event.target.closest("[data-view]"), remove=event.target.closest("[data-delete]");
  if(view){const row=state.history.find(item=>Number(item.id)===Number(view.dataset.view));if(row)say(`${titleCase(row.expression)} · ${Number(row.confidence).toFixed(2)}% confidence · ${row.method} · ${row.time}${Number(row.demo)?" · demo record":""}`);return;}
  if(remove){const row=state.history.find(item=>Number(item.id)===Number(remove.dataset.delete));if(!row)return;if(!window.confirm(`Delete this ${row.expression} recognition from history? This cannot be undone.`))return;
    remove.disabled=true;
    try{await api("/api/history/"+encodeURIComponent(row.id),{method:"DELETE",headers:head});say("Recognition deleted.","success");await loadDashboard();await loadHistory();}
    catch(error){remove.disabled=false;say(error.message,"error");}
  }
});
$("pagination").addEventListener("click",event=>{const button=event.target.closest("[data-page]");if(!button||button.disabled)return;state.page=Number(button.dataset.page);renderHistory();});
$("pdfHistory").addEventListener("click",exportPdf);
$("pdfAnalytics").addEventListener("click",exportPdf);
window.addEventListener("hashchange",activateRoute);
window.addEventListener("resize",()=>{drawDashboardCharts();if($("analytics").classList.contains("on"))drawActivity($("analyticsActivity"),state.allHistory);});
window.addEventListener("beforeunload",stopCamera);

CLASSES.forEach(c=>$("filter").add(new Option(titleCase(c),c)));
$("today").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"});
setTheme(localStorage.getItem("emotia-theme")||"dark");
setCollapsed(localStorage.getItem("emotia-collapsed")==="1");
setThreshold(localStorage.getItem("emotia-threshold")||30);
if(!location.hash) history.replaceState(null,"",location.pathname+"#home");
activateRoute();
loadDashboard().catch(error=>say("Dashboard could not load: "+error.message,"error"));
