/* Voice and product answers for the "Ask me" chatbot. The name/email/message flow is unchanged.
   Uses the browser's own speech features (no API key). Answers come from the site catalogue. */
(function () {
  'use strict';
  var form = document.getElementById('vf-chat-input-row');
  var send = window.vfHandleSubmit;
  if (!form || !send) return;
  var input = document.getElementById('vf-chat-input');
  var body = document.getElementById('vf-chat-body');
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis;
  var byVoice = false;

  var GENERIC = /^(dog|dogs|cat|cats|fish|bird|birds|food|feet|premium|aquarium|tank|puppy|kitten|small|pet|pets|toy|toys|water|live|plant|plants)$/;
  var GROUPS = [
    [/\b(dogs?|pupp(y|ies))\b/, 'Dogs', 'dogs'], [/\b(cats?|kittens?)\b/, 'Cats', 'cats'],
    [/\bfish(es)?\b/, 'Fish', 'fish'], [/\bbirds?\b/, 'Birds', 'birds']
  ];
  function norm(t) { return ' ' + String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' '; }

  function find(q) {
    var list = window.VPW_PRODUCTS || [];
    var scored = list.map(function (p) {
      var name = norm(p.name), score = 0;
      if (q.indexOf(name) > -1 || q.indexOf(name.replace(/ $/, 's ')) > -1) score = 100 + name.length;
      else name.trim().split(' ').forEach(function (w) {
        if (w.length > 3 && !GENERIC.test(w) && q.indexOf(' ' + w + ' ') > -1) score += w.length;
      });
      return { p: p, score: score };
    }).filter(function (x) { return x.score; }).sort(function (a, b) { return b.score - a.score; });
    return scored.length ? scored.filter(function (x) { return x.score === scored[0].score; }).slice(0, 3).map(function (x) { return x.p; }) : [];
  }

  function price(p) { return !p.priceOnRequest && Number(p.price) > 0 ? '₹' + Number(p.price).toLocaleString('en-IN') : 'price on request'; }

  function answer(text) {
    var q = norm(text), hits = find(q);
    if (hits.length) {
      return { links: hits.map(function (p) { return [p.name, '/product?id=' + encodeURIComponent(p.slug)]; }),
        text: hits.map(function (p) {
          var stock = p.availability === 'Out of Stock' ? ', currently out of stock' : p.availability === 'Available' ? ', available' : '';
          return p.name + ': ' + price(p) + stock + '.';
        }).join(' ') };
    }
    for (var i = 0; i < GROUPS.length; i++) {
      if (!GROUPS[i][0].test(q)) continue;
      var all = (window.VPW_PRODUCTS || []).filter(function (p) { return p.type === 'pet' && p.category === GROUPS[i][1]; });
      if (!all.length) break;
      return { links: [['See all ' + GROUPS[i][2], '/' + GROUPS[i][2]]],
        text: 'We list ' + all.length + ' ' + GROUPS[i][2] + ', including ' + all.slice(0, 5).map(function (p) { return p.name; }).join(', ') + '. Ask me any name for its price.' };
    }
    if (/\b(price|cost|how much|available|do you have|have you got)\b/.test(q)) {
      return { links: [['Ask on WhatsApp', 'https://wa.me/917845452727']], text: 'Sorry, I could not find that on our website. Please ask our team on WhatsApp.' };
    }
    return null;
  }

  
function speak(text) {
  if (!synth) return;

  synth.cancel();

  var u = new SpeechSynthesisUtterance(
    text.replace(/₹([\d,]+)/g, '$1 rupees')
        .replace(/[^\w\s.,:'?!&-]/g, '')
  );

  var voices = synth.getVoices();

  // Prefer natural Indian English voices.
  var preferred = [
    'Google English (India)',
    'Microsoft Heera',
    'Microsoft Neerja',
    'Microsoft Aarti'
  ];

  var voice = null;

  for (var i = 0; i < preferred.length && !voice; i++) {
    voice = voices.find(function (v) {
      return v.name.indexOf(preferred[i]) !== -1 &&
             v.lang.toLowerCase().indexOf('en-in') === 0;
    });
  }

  if (!voice) {
    voice = voices.find(function (v) {
      return v.lang.toLowerCase().indexOf('en-in') === 0;
    });
  }

  if (!voice) {
    voice = voices.find(function (v) {
      return v.lang.toLowerCase().indexOf('en') === 0;
    });
  }

  u.lang = voice ? voice.lang : 'en-IN';

  if (voice) u.voice = voice;

  // Friendly, playful, higher-pitched delivery.
  u.pitch = 1.8;
  u.rate = 0.92;
  u.volume = 1;

  synth.speak(u);
}

  function reply(a, spoken) {
    setTimeout(function () {
      window.vfBotSay(a.text);
      a.links.forEach(function (l) {
        var link = document.createElement('a');
        link.href = l[1]; link.textContent = ' ' + l[0] + ' →'; link.style.display = 'block'; link.style.color = '#0c447c';
        body.lastChild.appendChild(link);
      });
      body.scrollTop = body.scrollHeight;
      if (spoken) speak(a.text);
    }, 300);
  }

  window.vfHandleSubmit = function (e) {
    var spoken = byVoice; byVoice = false;
    var value = input.value.trim();
    var intro = value.match(/^(?:my name is|i am|i'm|this is)\s+(.+)$/i);
    var step = vfStep;
    if (step === 0 && intro) { input.value = intro[1]; value = intro[1]; }
    var a = value && !intro && value.indexOf('@') < 0 ? answer(value) : null;
    if (a && step !== 2) {           /* a product question: answer it and stay on the same step */
      e.preventDefault(); window.vfUserSay(value); input.value = ''; reply(a, spoken); return false;
    }
    var result = send(e);            /* normal flow; a message to the team is still sent */
    if (a) reply(a, spoken);
    else if (spoken && value) setTimeout(function () { var bots = body.querySelectorAll('.vf-msg.bot'); if (bots.length) speak(bots[bots.length - 1].textContent); }, 450);
    return result;
  };

  /* greeting mentions that products can be asked about */
  var say = window.vfBotSay;
  window.vfBotSay = function (t) {
    say(/^Hi! Welcome/.test(t) ? 'Hi! Welcome to Vimal Pets & Toys 🐾 Ask me about any pet or product' + (Recognition ? ' (tap the mic to speak)' : '') + ", or tell me your name to send us a message." : t);
  };

  var toggle = window.vfToggleChat;
  window.vfToggleChat = function () { if (synth) synth.cancel(); toggle(); };

  if (!Recognition) return; /* browsers without speech input keep the typed chat */
  var mic = document.createElement('button');
  mic.type = 'button'; mic.id = 'vf-mic'; mic.setAttribute('aria-label', 'Ask by voice');
  mic.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="white" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/></svg>';
  form.insertBefore(mic, form.querySelector('button[type="submit"]'));
  input.style.minWidth = '0';

  var rec = null;
  function done() { rec = null; mic.style.background = ''; input.placeholder = 'Type your answer...'; }
  mic.addEventListener('click', function () {
    if (rec) { rec.stop(); return; }
    if (synth) { synth.cancel(); synth.speak(new SpeechSynthesisUtterance('')); } /* lets iPhones speak later */
    rec = new Recognition();
    rec.lang = 'en-IN'; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onresult = function (ev) {
      input.value = ev.results[0][0].transcript.replace(/\.$/, '');
      byVoice = true;
      form.requestSubmit();
    };
    rec.onerror = function (ev) {
      if (ev.error === 'not-allowed') window.vfBotSay('Please allow microphone access to ask by voice.');
      else if (ev.error !== 'aborted') window.vfBotSay("Sorry, I didn't catch that. Please try again or type it.");
    };
    rec.onend = done;
    mic.style.background = '#d62828'; input.placeholder = 'Listening...';
    rec.start();
  });
})();
