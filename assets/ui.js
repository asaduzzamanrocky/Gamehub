/* Batcave Gaming Lounge page UI: nav, VS intro, station select, bat scroller, WhatsApp booking.
   The 3D scene (world.js) reads window.JOYPIT.station (0..5) and window.JOYPIT.mouse. */
(function () {
  /* ===== SETTINGS: change these ===== */
  var WHATSAPP_NUMBER = "8801XXXXXXXXX";          // country code + number, no + or spaces
  /* ================================== */

  document.documentElement.classList.add("js");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // stats are 0..10 for the bars on the select screen
  var STATIONS = [
    { name: "PlayStation 5",   short: "PS5",       seats: "10 seats", line: "4K 120Hz screens and DualSense controllers.", price: "৳150", unit: "an hour",    stats: [["Players", 4, "1–4"], ["Screen", 9, "55\" 4K"], ["Library", 9, "60+ games"]] },
    { name: "Xbox Series X",   short: "Xbox",      seats: "6 seats",  line: "The whole Game Pass library, ready to play.", price: "৳150", unit: "an hour",    stats: [["Players", 4, "1–4"], ["Screen", 9, "55\" 4K"], ["Library", 10, "Game Pass"]] },
    { name: "Nintendo Switch", short: "Switch",    seats: "4 seats",  line: "Party games for big groups on the sofa.",     price: "৳120", unit: "an hour",    stats: [["Players", 8, "up to 8"], ["Screen", 6, "50\" HD"], ["Library", 6, "25+ games"]] },
    { name: "RTX gaming PC",   short: "Gaming PC", seats: "8 desks",  line: "240Hz monitors and pro headsets for ranked.", price: "৳100", unit: "an hour",    stats: [["Players", 1, "solo"], ["Screen", 10, "240Hz"], ["Library", 10, "Steam + more"]] },
    { name: "VR room",         short: "VR",        seats: "2 rooms",  line: "Wireless headsets, with staff on hand.",      price: "৳200", unit: "per 30 min", stats: [["Players", 2, "1–2"], ["Screen", 8, "headset"], ["Library", 5, "15+ games"]] },
    { name: "Racing rig",      short: "Racing",    seats: "2 rigs",   line: "Force-feedback wheel, pedals and bucket seat.", price: "৳180", unit: "per 30 min", stats: [["Players", 2, "1–2"], ["Screen", 9, "triple"], ["Library", 4, "racing"]] }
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

  /* mouse for the 3D scene */
  addEventListener("pointermove", function (e) {
    window.JOYPIT.mouse.x = e.clientX / innerWidth - 0.5;
    window.JOYPIT.mouse.y = e.clientY / innerHeight - 0.5;
  }, { passive: true });

  /* station select: a character-select grid */
  var grid = $("stationSelect"), bars = $("stBars");
  STATIONS.forEach(function (st, i) {
    var b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", "false");
    var strong = document.createElement("strong"); strong.textContent = st.short;
    var small = document.createElement("small"); small.textContent = st.seats;
    b.appendChild(strong); b.appendChild(small);
    b.addEventListener("click", function () { pick(i); });
    b.addEventListener("keydown", function (e) {
      var k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (k) { e.preventDefault(); var n = (i + k + STATIONS.length) % STATIONS.length; pick(n); grid.children[n].focus(); }
    });
    grid.appendChild(b);
  });
  st_bars();
  function st_bars() {
    STATIONS[0].stats.forEach(function () {
      var li = document.createElement("li");
      li.appendChild(document.createElement("span"));
      var i = document.createElement("i"); i.appendChild(document.createElement("span")); li.appendChild(i);
      li.appendChild(document.createElement("em"));
      bars.appendChild(li);
    });
  }
  function pick(i) {
    var st = STATIONS[i];
    window.JOYPIT.station = i;
    Array.prototype.forEach.call(grid.children, function (b, k) { b.setAttribute("aria-checked", String(k === i)); b.tabIndex = k === i ? 0 : -1; });
    $("stName").textContent = st.name; $("stLine").textContent = st.line;
    $("stPrice").textContent = st.price; $("stUnit").textContent = st.unit;
    $("stBook").setAttribute("data-pick", st.name);
    Array.prototype.forEach.call(bars.children, function (li, k) {
      var s = st.stats[k];
      li.children[0].textContent = s[0];
      li.children[1].firstChild.style.width = (s[1] * 10) + "%";
      li.children[2].textContent = s[2];
    });
  }
  pick(0);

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
    // the one orchestrated moment: health bars fill, VS slams in, then the headline
    tl.from(".hud__side i span", { scaleX: 0, duration: 1.1, ease: "power3.out" })
      .from(".vs", { scale: 1.6, opacity: 0, duration: .6, ease: "back.out(2)" }, "-=.6")
      .to(".vs", { opacity: .35, duration: 1.2, delay: 1.4 }, ">")
      .from(".hero__title .line > span", { yPercent: 115, duration: 1.1, stagger: .1 }, "-=.3")
      .to(".hero .reveal", { opacity: 1, y: 0, duration: .9, stagger: .08 }, "-=.8");
    // round clock counts down from 99 while the page is open, like a fight timer
    var clk = document.querySelector(".hud__clock"), n = 99;
    setInterval(function () { n = n > 0 ? n - 1 : 99; clk.textContent = String(n).padStart(2, "0"); }, 1000);
    gsap.utils.toArray("main .reveal").forEach(function (el) {
      if (el.closest(".hero")) return;
      gsap.to(el, { opacity: 1, y: 0, duration: 1, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 88%" } });
    });
  }
  window.JOYPIT.start = start;
  // Show the page as soon as the text and fonts are ready; the 3D scene fades in behind it when it has drawn.
  // (On fast connections world.js is usually ready first and opens the page itself.)
  function open() { if (window.JOYPIT.started) return; window.JOYPIT.started = true; start(); var l = $("loader"); if (l) l.classList.add("done"); }
  var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  Promise.race([fontsReady, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () { setTimeout(open, 400); });
  setTimeout(open, 4000);
})();
