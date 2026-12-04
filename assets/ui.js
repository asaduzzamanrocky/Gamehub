/* Batcave Gaming Lounge page UI: nav, reveals, counters, marquee, station carousel state, WhatsApp booking.
   The 3D scene (world.js) reads window.JOYPIT.station (0..5, fractional while scrolling). */
(function () {
  /* ===== SETTINGS: change these ===== */
  var WHATSAPP_NUMBER = "8801XXXXXXXXX";          // country code + number, no + or spaces
  /* ================================== */

  document.documentElement.classList.add("js");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  var STATIONS = [
    { name: "PlayStation 5",   facts: "10 stations · 4K 120Hz screens · DualSense", price: "৳150", unit: "an hour" },
    { name: "Xbox Series X",   facts: "6 stations · Game Pass library · 4 players", price: "৳150", unit: "an hour" },
    { name: "Nintendo Switch", facts: "4 stations · party games · up to 8 players", price: "৳120", unit: "an hour" },
    { name: "RTX gaming PC",   facts: "8 desks · 240Hz monitors · pro headsets",    price: "৳100", unit: "an hour" },
    { name: "VR room",         facts: "2 rooms · wireless headsets · staff on hand", price: "৳200", unit: "per 30 min" },
    { name: "Racing rig",      facts: "2 rigs · force-feedback wheel · bucket seat", price: "৳180", unit: "per 30 min" }
  ];
  window.JOYPIT = { station: 0, stations: STATIONS, mouse: { x: 0, y: 0 } };

  var $ = function (id) { return document.getElementById(id); };
  $("yr").textContent = new Date().getFullYear();

  /* nav */
  var nav = $("nav"), burger = $("burger");
  addEventListener("scroll", function () { nav.classList.toggle("scrolled", scrollY > 30); }, { passive: true });
  burger.addEventListener("click", function () {
    var open = nav.classList.toggle("open");
    burger.setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll(".nav__links a").forEach(function (a) {
    a.addEventListener("click", function () { nav.classList.remove("open"); burger.setAttribute("aria-expanded", "false"); });
  });

  /* cursor glow + mouse for the 3D scene */
  var glow = $("cursorGlow");
  addEventListener("pointermove", function (e) {
    window.JOYPIT.mouse.x = e.clientX / innerWidth - 0.5;
    window.JOYPIT.mouse.y = e.clientY / innerHeight - 0.5;
    if (glow) { glow.style.left = e.clientX + "px"; glow.style.top = e.clientY + "px"; }
  }, { passive: true });

  /* marquee */
  var games = ["GTA VI", "EA Sports FC", "Tekken 8", "Valorant", "Resident Evil Requiem", "Call of Duty", "007 First Light", "Fortnite", "Gran Turismo 7", "Saros", "PUBG", "Mortal Kombat 1", "Cricket 24", "Nioh 3", "Counter-Strike 2", "Rocket League"];
  function fill(el, list) {
    el.textContent = "";
    list.concat(list).forEach(function (g) { var s = document.createElement("span"); s.textContent = g; el.appendChild(s); });
  }
  fill($("mq1"), games);
  

  /* station tabs */
  var tabs = $("stationTabs"), sec = $("stations");
  STATIONS.forEach(function (s, i) {
    var b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "tab"); b.textContent = s.name.replace("Nintendo ", "").replace(" Series X", "");
    b.addEventListener("click", function () {
      var top = sec.offsetTop, span = sec.offsetHeight - innerHeight;
      scrollTo({ top: top + span * ((i + 0.5) / STATIONS.length), behavior: reduce ? "auto" : "smooth" });
    });
    tabs.appendChild(b);
  });
  var lastIdx = -1;
  function setStation(i) {
    if (i === lastIdx) return; lastIdx = i;
    var s = STATIONS[i];
    $("stNum").textContent = String(i + 1).padStart(2, "0") + " / 0" + STATIONS.length;
    $("stName").textContent = s.name; $("stFacts").textContent = s.facts;
    $("stPrice").textContent = s.price; $("stUnit").textContent = s.unit;
    tabs.querySelectorAll("button").forEach(function (b, k) { b.setAttribute("aria-selected", String(k === i)); });
    if (window.gsap && !reduce) gsap.fromTo("#stationInfo > *", { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: .45, stagger: .05, ease: "power3.out" });
  }
  function onScrollStations() {
    var top = sec.offsetTop, span = sec.offsetHeight - innerHeight;
    var p = Math.min(1, Math.max(0, (scrollY - top) / span));
    var f = p * STATIONS.length;                       // 0..6
    window.JOYPIT.station = Math.min(STATIONS.length - 1, Math.max(0, f - 0.5));
    setStation(Math.min(STATIONS.length - 1, Math.floor(f)));
    $("stProgress").style.width = (p * 100) + "%";
  }
  addEventListener("scroll", onScrollStations, { passive: true });
  addEventListener("resize", onScrollStations);
  onScrollStations();

  /* active nav link */
  var links = document.querySelectorAll(".nav__links a");
  var secs = Array.prototype.map.call(links, function (a) { return document.querySelector(a.getAttribute("href")); });
  addEventListener("scroll", function () {
    var y = scrollY + innerHeight * 0.4, k = -1;
    secs.forEach(function (s, i) { if (s && s.offsetTop <= y) k = i; });
    links.forEach(function (a, i) { a.classList.toggle("active", i === k); });
  }, { passive: true });


  /* bat scroller: icon slides down the right edge with the page, and can be dragged or clicked */
  (function () {
    var bar = $("batScroll"), icon = $("batIcon"), fill = $("batFill");
    if (!bar) return;
    var max = function () { return document.documentElement.scrollHeight - innerHeight; };
    function draw() {
      var p = max() > 0 ? Math.min(1, Math.max(0, scrollY / max())) : 0, h = bar.clientHeight;
      icon.style.top = (p * h) + "px"; fill.style.height = (p * h) + "px";
    }
    function jump(e) {
      var r = bar.getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      scrollTo({ top: p * max(), behavior: "instant" });
    }
    var dragging = false;
    bar.addEventListener("pointerdown", function (e) { dragging = true; bar.classList.add("drag"); bar.setPointerCapture(e.pointerId); jump(e); e.preventDefault(); });
    bar.addEventListener("pointermove", function (e) { if (dragging) jump(e); });
    ["pointerup", "pointercancel"].forEach(function (ev) { bar.addEventListener(ev, function () { dragging = false; bar.classList.remove("drag"); }); });
    addEventListener("scroll", draw, { passive: true }); addEventListener("resize", draw); draw();
  })();

  /* booking -> WhatsApp */
  var fDate = $("fDate"); fDate.min = new Date().toISOString().split("T")[0];
  document.querySelectorAll("[data-pick]").forEach(function (a) {
    a.addEventListener("click", function () { $("fStation").value = a.getAttribute("data-pick"); });
  });
  var wa = "https://wa.me/" + WHATSAPP_NUMBER;
  $("waFloat").href = wa + "?text=" + encodeURIComponent("Hi Batcave! I want to book a station.");
  $("waFloat").target = "_blank"; $("waFloat").rel = "noopener";
  var sending = false;
  $("bookForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (sending) return;
    // clean every value: strip control characters and angle brackets, collapse spaces, cap the length
    var clean = function (s, max) { return String(s).replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max); };
    var v = function (id) { var el = $(id); return clean(el.value, +(el.getAttribute("maxlength") || 80)); };
    var problem = null;
    if (!v("fName") || v("fName").length < 2) problem = ["fName", "Write your name (at least 2 letters)."];
    else if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(v("fPhone").replace(/[\s-]/g, ""))) problem = ["fPhone", "Write a Bangladeshi mobile number, like 01712345678."];
    else if (!v("fDate") || v("fDate") < fDate.min) problem = ["fDate", "Pick today or a later date."];
    else if (!/^\d{2}:\d{2}$/.test(v("fTime"))) problem = ["fTime", "Pick a time."];
    var players = Math.round(+v("fPlayers"));
    if (!problem && !(players >= 1 && players <= 10)) problem = ["fPlayers", "Players must be between 1 and 10."];
    var allowed = Array.prototype.map.call($("fStation").options, function (o) { return o.value; });
    if (!problem && allowed.indexOf($("fStation").value) < 0) problem = ["fStation", "Choose a station from the list."];
    document.querySelectorAll("#bookForm [aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
    if (problem) { var bad = $(problem[0]); bad.setAttribute("aria-invalid", "true"); bad.focus(); $("formNote").textContent = problem[1]; return; }
    sending = true; setTimeout(function () { sending = false; }, 5000);   // one booking per 5 seconds from this page
    var msg = "New booking - Batcave Gaming Lounge, Barishal\nName: " + v("fName") + "\nPhone: " + v("fPhone") + "\nStation: " + v("fStation") +
      "\nPlayers: " + players + "\nDate: " + v("fDate") + "\nTime: " + v("fTime");
    var url = wa + "?text=" + encodeURIComponent(msg);
    // open WhatsApp in a new tab without giving it access to this page (never navigates the site away)
    var a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
    document.body.appendChild(a); a.click(); a.remove();
    $("formNote").textContent = "WhatsApp opened with your booking. Press send there to confirm.";
  });

  /* entrance + reveals */
  function start() {
    if (!window.gsap || reduce) { document.querySelectorAll(".reveal").forEach(function (el) { el.style.opacity = 1; el.style.transform = "none"; }); return; }
    gsap.registerPlugin(ScrollTrigger);
    gsap.ticker.lagSmoothing(0);   // on slow devices animations jump to time instead of crawling
    var tl = gsap.timeline({ defaults: { ease: "expo.out" } });
    tl.from(".hero__title .line > span", { yPercent: 115, duration: 1.3, stagger: .12 })
      .to(".hero .reveal", { opacity: 1, y: 0, duration: 1, stagger: .1 }, "-=.9");
    document.querySelectorAll(".stats [data-count]").forEach(function (el) {
      var o = { v: 0 };
      gsap.to(o, { v: +el.dataset.count, duration: 2, delay: .6, ease: "power2.out", onUpdate: function () { el.textContent = Math.round(o.v) + (el.dataset.suffix || ""); } });
    });
    gsap.utils.toArray("main .reveal").forEach(function (el) {
      if (el.closest(".hero")) return;
      gsap.to(el, { opacity: 1, y: 0, duration: 1, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 88%" } });
    });
    gsap.to("#mq1", { xPercent: -50, duration: 40, ease: "none", repeat: -1 });
  }
  window.JOYPIT.start = start;
  // Show the page as soon as the text and fonts are ready; the 3D scene fades in behind it when it has drawn.
  // (On fast connections world.js is usually ready first and opens the page itself.)
  function open() { if (window.JOYPIT.started) return; window.JOYPIT.started = true; start(); var l = $("loader"); if (l) l.classList.add("done"); }
  var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  Promise.race([fontsReady, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () { setTimeout(open, 400); });
  setTimeout(open, 4000);
})();
