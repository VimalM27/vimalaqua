/* The "Ask me" chatbot, shared by every customer page. Edit it here. */
if (!document.getElementById('vf-chat-window')) {
  const vfStyle = document.createElement('style');
  vfStyle.textContent = "\n  #vf-chat-bubble {\n    position: fixed;\n    bottom: 24px;\n    right: 24px;\n    width: 58px;\n    height: 58px;\n    border-radius: 50%;\n    background: #0c447c;\n    display: flex;\n    align-items: center;\n    justify-content: center;\n    cursor: pointer;\n    box-shadow: 0 4px 14px rgba(0,0,0,0.25);\n    z-index: 9998;\n    transition: transform 0.15s ease;\n  }\n  #vf-chat-bubble:hover { transform: scale(1.06); }\n \n  #vf-chat-window {\n    position: fixed;\n    bottom: 96px;\n    right: 24px;\n    width: 320px;\n    max-width: calc(100vw - 32px);\n    height: 440px;\n    max-height: calc(100vh - 140px);\n    background: #fff;\n    border-radius: 14px;\n    box-shadow: 0 10px 40px rgba(0,0,0,0.25);\n    display: none;\n    flex-direction: column;\n    overflow: hidden;\n    z-index: 9999;\n    font-family: Arial, sans-serif;\n  }\n  #vf-chat-window.vf-open { display: flex; }\n \n  #vf-chat-header {\n    background: #0c447c;\n    color: #fff;\n    padding: 14px 16px;\n    font-size: 15px;\n    font-weight: bold;\n    display: flex;\n    justify-content: space-between;\n    align-items: center;\n  }\n  #vf-chat-close { cursor: pointer; font-size: 20px; line-height: 1; }\n \n  #vf-chat-body {\n    flex: 1;\n    padding: 14px;\n    overflow-y: auto;\n    background: #f4f7fb;\n    display: flex;\n    flex-direction: column;\n    gap: 10px;\n  }\n \n  .vf-msg {\n    max-width: 80%;\n    padding: 9px 13px;\n    border-radius: 14px;\n    font-size: 13.5px;\n    line-height: 1.4;\n  }\n  .vf-msg.bot {\n    background: #e6f1fb;\n    color: #042c53;\n    align-self: flex-start;\n    border-bottom-left-radius: 4px;\n  }\n  .vf-msg.user {\n    background: #0c447c;\n    color: #fff;\n    align-self: flex-end;\n    border-bottom-right-radius: 4px;\n  }\n \n  #vf-chat-input-row {\n    display: flex;\n    gap: 8px;\n    padding: 10px;\n    border-top: 1px solid #e2e2e2;\n    background: #fff;\n  }\n  #vf-chat-input {\n    flex: 1;\n    border: 1px solid #ccc;\n    border-radius: 20px;\n    padding: 8px 14px;\n    font-size: 13.5px;\n    outline: none;\n  }\n  #vf-chat-input:focus { border-color: #0c447c; }\n  #vf-chat-input-row button {\n    background: #0c447c;\n    border: none;\n    border-radius: 50%;\n    width: 36px;\n    height: 36px;\n    display: flex;\n    align-items: center;\n    justify-content: center;\n    cursor: pointer;\n    flex-shrink: 0;\n  }\n\n  /* Bubble: sits to the left of the chat button */\n  #askBubble {\n    position: fixed;\n    right: 100px;      /* distance from the right edge: adjust to your button */\n    bottom: 38px;      /* align vertically with the button: adjust */\n    background: #fff;\n    color: #0a1a3a;\n    font: 600 14px/1 Arial, sans-serif;\n    padding: 10px 16px;\n    border-radius: 20px;\n    box-shadow: 0 4px 14px rgba(0,0,0,.25);\n    z-index: 9999;\n    cursor: pointer;\n    opacity: 0;\n    animation: askIn .5s ease 1.5s forwards, askFloat 2s ease-in-out 2s infinite;\n  }\n  /* Little arrow pointing to the button */\n  #askBubble::after {\n    content: \"\";\n    position: absolute;\n    right: -6px; top: 50%;\n    width: 12px; height: 12px;\n    background: #fff;\n    transform: translateY(-50%) rotate(45deg);\n  }\n  @keyframes askIn    { from {opacity:0; transform:translateX(20px)} to {opacity:1; transform:translateX(0)} }\n  @keyframes askFloat { 0%,100% {transform:translateX(0)} 50% {transform:translateX(-6px)} }\n\n  /* Pulse ring on the chat button: change the selector to match yours */\n  #vf-chat-bubble { position: fixed; }\n  #vf-chat-bubble::before {\n    content: \"\";\n    position: absolute; inset: 0;\n    border-radius: 50%;\n    background: rgba(13,71,120,.5);\n    z-index: -1;\n    animation: askPulse 2s ease-out infinite;\n  }\n  @keyframes askPulse { 0% {transform:scale(1); opacity:.7} 100% {transform:scale(1.6); opacity:0} }\n\n  /* keep page-wide button/input styles from reshaping the chat */\n  #vf-chat-window, #vf-chat-window * { box-sizing: border-box; }\n  #vf-chat-input-row { margin: 0; max-width: none; background: #fff; }\n  #vf-chat-input-row input#vf-chat-input { flex: 1; width: auto; min-width: 0; margin: 0; height: 38px; background: #fff; color: #111; }\n  #vf-chat-input-row button { width: 36px !important; min-width: 36px; height: 36px; margin: 0 !important; padding: 0 !important; }\n";
  document.head.appendChild(vfStyle);
  document.body.insertAdjacentHTML('beforeend', "<div id=\"vf-chat-bubble\" onclick=\"vfToggleChat()\">\n  <svg viewBox=\"0 0 24 24\" width=\"26\" height=\"26\" fill=\"none\" stroke=\"white\" stroke-width=\"2\">\n    <path d=\"M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z\"/>\n  </svg>\n</div>\n \n<div id=\"vf-chat-window\">\n  <div id=\"vf-chat-header\">\n    <span>Chat with Vimal Pets & Toys</span>\n    <span id=\"vf-chat-close\" onclick=\"vfToggleChat()\">&times;</span>\n  </div>\n \n  <div id=\"vf-chat-body\"></div>\n \n  <form id=\"vf-chat-input-row\" onsubmit=\"return vfHandleSubmit(event)\">\n    <input type=\"text\" id=\"vf-chat-input\" placeholder=\"Type your answer...\" autocomplete=\"off\" />\n    <button type=\"submit\">\n      <svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"white\" stroke-width=\"2\">\n        <path d=\"M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z\"/>\n      </svg>\n    </button>\n  </form>\n</div>\n<div id=\"askBubble\">Ask me \ud83d\udc4b</div>");
}

/* load a script only when a page does not already have it */
const vfLoaded = {};
function vfNeed(missing, src) {
  if (!missing) return Promise.resolve();
  return vfLoaded[src] || (vfLoaded[src] = new Promise((done, fail) => {
    const el = document.createElement('script');
    el.src = src; el.onload = done; el.onerror = () => { delete vfLoaded[src]; fail(new Error('Could not load ' + src)); };
    document.body.appendChild(el);
  }));
}
/* keeps a copy of the enquiry in the CRM; the email is sent either way */
function vfSaveLead() {
  const lead = { name: vfData.name.slice(0, 120), email: vfData.email.slice(0, 150), message: vfData.message.slice(0, 2000), source: 'chatbot' };
  vfNeed(!window.supabase, 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')
    .then(() => vfNeed(typeof supabaseClient === 'undefined', '/js/supabaseClient.js'))
    .then(() => supabaseClient.from('crm_leads').insert([lead]))
    .then(r => { if (r.error) console.warn('Lead not saved:', r.error.message); })
    .catch(e => console.warn('Lead not saved:', e.message));
}

  // ---------------------------------------------------------
  // SETUP REQUIRED — fill these in from your EmailJS account
  // (sign up free at https://www.emailjs.com)
  // 1. Add an Email Service  -> copy its Service ID
  // 2. Create an Email Template with variables:
  //    {{name}}, {{email}}, {{message}}  -> copy its Template ID
  // 3. Account -> General -> copy your Public Key
  // ---------------------------------------------------------
  const VF_EMAILJS_PUBLIC_KEY  = "_bKOBVl00wVYTb-9k";
  const VF_EMAILJS_SERVICE_ID  = "service_etdxaxq";
  const VF_EMAILJS_TEMPLATE_ID = "template_ts6zubd";

 
  const vfBody = document.getElementById('vf-chat-body');
  const vfInput = document.getElementById('vf-chat-input');
  const vfWindow = document.getElementById('vf-chat-window');
 
  let vfStep = 0; // 0 = ask name, 1 = ask email, 2 = ask message, 3 = done
  let vfData = { name: '', email: '', message: '' };
  let vfStarted = false;
 
  function vfToggleChat() {
    vfWindow.classList.toggle('vf-open');
    if (vfWindow.classList.contains('vf-open') && !vfStarted) {
      vfStarted = true;
      vfBotSay("Hi! Welcome to Vimal Pets & Toys 🐾 What's your name?");
    }
  }
 
  function vfBotSay(text) {
    const el = document.createElement('div');
    el.className = 'vf-msg bot';
    el.textContent = text;
    vfBody.appendChild(el);
    vfBody.scrollTop = vfBody.scrollHeight;
  }
 
  function vfUserSay(text) {
    const el = document.createElement('div');
    el.className = 'vf-msg user';
    el.textContent = text;
    vfBody.appendChild(el);
    vfBody.scrollTop = vfBody.scrollHeight;
  }
 
  function vfIsValidEmail(str) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str);
  }
 
  function vfHandleSubmit(e) {
    e.preventDefault();
    const value = vfInput.value.trim();
    if (!value) return false;
 
    vfUserSay(value);
    vfInput.value = '';
 
    if (vfStep === 0) {
      vfData.name = value;
      vfStep = 1;
      setTimeout(() => vfBotSay(`Nice to meet you, ${vfData.name}! What's your email address?`), 300);
 
    } else if (vfStep === 1) {
      if (!vfIsValidEmail(value)) {
        setTimeout(() => vfBotSay("That doesn't look like a valid email. Could you try again?"), 300);
        return false;
      }
      vfData.email = value;
      vfStep = 2;
      setTimeout(() => vfBotSay("Great! What can we help you with?"), 300);
 
    } else if (vfStep === 2) {
      vfData.message = value;
      vfStep = 3;
      setTimeout(() => {
        vfBotSay("Thanks! Sending this to our team now...");
        vfSendEmail();
      }, 300);
    }
    return false;
  }
 
  function vfSendEmail() {
    vfSaveLead();
    vfNeed(!window.emailjs, 'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js').then(() => emailjs.send(VF_EMAILJS_SERVICE_ID, VF_EMAILJS_TEMPLATE_ID, {
      name: vfData.name,
      email: vfData.email,
      message: vfData.message
    }, VF_EMAILJS_PUBLIC_KEY)).then(() => {
      vfBotSay("You're all set! We'll get back to you soon. 🐶");
    }).catch((err) => {
      console.error('EmailJS error:', err);
      vfBotSay("Hmm, something went wrong sending that. Please try again later.");
    });
  }

/* "Ask me" label */
const vfAsk = document.getElementById('askBubble');
vfAsk.addEventListener('click', () => vfToggleChat());
new MutationObserver(() => { vfAsk.style.display = vfWindow.classList.contains('vf-open') ? 'none' : ''; })
  .observe(vfWindow, { attributes: true, attributeFilter: ['class'] });

/* product data is only needed once someone opens the chat */
new MutationObserver((m, o) => {
  if (!vfWindow.classList.contains('vf-open')) return;
  o.disconnect();
  vfNeed(!window.VPW_PRODUCTS, '/js/products-data.js').catch(e => console.warn(e.message));
}).observe(vfWindow, { attributes: true, attributeFilter: ['class'] });

/* voice input, spoken replies and product answers */
vfNeed(true, '/js/vf-voice.js?v=3').catch(e => console.warn(e.message));
