(()=>{"use strict";
const $=id=>document.getElementById(id);
let latestUrl="";
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
function photoPlan(text){
 const out={},notes=[];
 for(const key of ["brightness","contrast","saturation"]){
  const by=new RegExp("(?:increase|raise|boost|decrease|lower|reduce)\\s+"+key+"\\s+by\\s+([+-]?\\d+(?:\\.\\d+)?)\\s*%?","i").exec(text);
  const to=new RegExp(key+"\\s+(?:to\\s*)?([+-]?\\d+(?:\\.\\d+)?)\\s*%?","i").exec(text);
  if(by){const sign=/(?:decrease|lower|reduce)\\s+$/i.test(text.slice(Math.max(0,by.index-12),by.index))?-1:1;out[key]=clamp(100+sign*Math.abs(Number(by[1])),0,200);}
  else if(to)out[key]=clamp(Number(to[1]),0,200);
 }
 const warmth=/(?:warmth|temperature)\\s*(?:to|by)?\\s*([+-]?\\d+(?:\\.\\d+)?)/i.exec(text);
 if(warmth)out.warmth=clamp(Number(warmth[1]),-50,50);
 if(!Object.keys(out).length)throw new Error("Belum ada instruksi foto yang dikenali. Coba: brightness to 120%, contrast to 110%, saturation by 15%, warmth +8.");
 return {kind:"photo",settings:out,notes};
}
function videoPlan(text){
 const m=/(?:trim|cut)\\s+(?:the\\s+clip\\s+)?(?:from\\s+)?(\\d+(?:\\.\\d+)?)\\s*(?:s|sec|seconds)?\\s+(?:to|through|until|-)\\s+(\\d+(?:\\.\\d+)?)\\s*(?:s|sec|seconds)?/i.exec(text);
 if(!m)throw new Error("Instruksi video belum dikenali. Coba: trim from 1.5 to 8 seconds.");
 const start=Number(m[1]),end=Number(m[2]);
 if(!(end>start&&end-start>=.1&&end<=3600))throw new Error("Rentang video tidak valid. OUT harus lebih besar dari IN dan durasi minimal 0,1 detik.");
 return {kind:"video",settings:{start,end}};
}
function build(){
 const type=$("mediaType").value,text=$("prompt").value.trim();
 if(!text){$("status").textContent="Tuliskan instruksi editing terlebih dahulu.";return;}
 try{
  const plan=type==="photo"?photoPlan(text):videoPlan(text);
  const params=new URLSearchParams({promptSource:"zero"});
  for(const [key,value] of Object.entries(plan.settings))params.set(key,String(value));
  latestUrl=(type==="photo"?"/editor.html":"/video.html")+"?"+params.toString();
  $("openEditor").href=latestUrl;$("openEditor").setAttribute("aria-disabled","false");
  $("openEditor").textContent=type==="photo"?"Open Photo Studio":"Open Video Studio";
  $("plan").textContent=(type==="photo"?"PHOTO EDIT PLAN\n":"VIDEO EDIT PLAN\n")+Object.entries(plan.settings).map(([k,v])=>k.toUpperCase()+": "+v+(["brightness","contrast","saturation"].includes(k)?"%":k==="start"||k==="end"?" s":"")).join("\n")+"\n\nThe values will be loaded into the editor controls. Review them and choose your source media there.";
  $("details").textContent="Local-only settings · no media uploaded · no model inference · original file remains unchanged.";
  $("status").textContent="Edit plan created. Review the values, then open the editor.";
 }catch(error){latestUrl="";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");$("plan").textContent="No valid plan yet."; $("details").textContent="";$("status").textContent=error.message;}
}
$("analyze").addEventListener("click",build);
$("example").addEventListener("click",()=>{$("prompt").value=$("mediaType").value==="photo"?"Increase brightness by 15%, contrast to 112%, saturation by 8%, warmth +6.":"Trim from 1.5 to 8 seconds.";build();});
$("clear").addEventListener("click",()=>{$("prompt").value="";latestUrl="";$("plan").textContent="Your edit plan will appear here.";$("details").textContent="No plan generated yet.";$("status").textContent="Cleared.";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");});
$("mediaType").addEventListener("change",()=>{$("prompt").placeholder=$("mediaType").value==="photo"?"Increase brightness by 15%, contrast to 112%, saturation by 8%, warmth +6.":"Trim from 1.5 to 8 seconds.";latestUrl="";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");});
$("openEditor").addEventListener("click",event=>{if(!latestUrl)event.preventDefault();});
})();