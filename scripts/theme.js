'use strict';
/* Light / dark switch for the server-rendered pages (/ai, /pq). Same storage key as the map ("synapse.theme"),
   so a choice made on one page holds on the others. Dark by default, like the map.
   The switch animates as a circle opening from the button (View Transitions); browsers without it,
   and visitors who ask for reduced motion, get a short colour fade instead. */

/* in <head>, before the styles paint: no flash of the wrong theme */
const HEAD = '<script>(function(){var t="dark";try{t=localStorage.getItem("synapse.theme")||"dark"}catch(e){}document.documentElement.dataset.theme=t==="light"?"light":"dark"})();</script>';

const CSS = `
.theme-btn{position:fixed;top:max(14px,env(safe-area-inset-top,0px));right:max(14px,env(safe-area-inset-right,0px));z-index:10;width:38px;height:38px;border-radius:10px;border:1px solid var(--line);background:var(--sheet);color:var(--fg);display:grid;place-items:center;cursor:pointer;padding:0;transition:transform .2s ease,border-color .2s ease}
.theme-btn:hover{border-color:var(--accent);transform:rotate(-12deg)}
.theme-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.theme-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.theme-btn .i-moon{display:none}
:root[data-theme="light"] .theme-btn .i-sun{display:none}
:root[data-theme="light"] .theme-btn .i-moon{display:block}
::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}
::view-transition-new(root){z-index:2}
.theming,.theming *{transition:background-color .35s ease,color .35s ease,border-color .35s ease,fill .35s ease!important}`;

const BUTTON = '<button class="theme-btn" id="theme-btn" type="button" title="Light or dark" aria-label="Switch to light mode">' +
  '<svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
  '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg></button>';

/* dark and light page backgrounds, for the browser bar colour */
function script(darkBg, lightBg) {
  return `<script>(function(){
var b=document.getElementById("theme-btn"),r=document.documentElement;
function ui(){var l=r.dataset.theme==="light";b.setAttribute("aria-label",l?"Switch to dark mode":"Switch to light mode");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",l?"${lightBg}":"${darkBg}")}
function flip(){r.dataset.theme=r.dataset.theme==="light"?"dark":"light";try{localStorage.setItem("synapse.theme",r.dataset.theme)}catch(e){}ui()}
b.addEventListener("click",function(ev){
  var still=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(!document.startViewTransition||still){r.classList.add("theming");flip();setTimeout(function(){r.classList.remove("theming")},400);return}
  var x=ev.clientX||innerWidth-30,y=ev.clientY||30,rad=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  document.startViewTransition(flip).ready.then(function(){
    r.animate({clipPath:["circle(0px at "+x+"px "+y+"px)","circle("+rad+"px at "+x+"px "+y+"px)"]},{duration:550,easing:"cubic-bezier(.4,0,.2,1)",pseudoElement:"::view-transition-new(root)"});
  });
});
ui();
})();</script>`;
}

module.exports = { HEAD, CSS, BUTTON, script };
