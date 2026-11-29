(()=>{"use strict";
const $=id=>document.getElementById(id);
let latestUrl="";
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const PHOTO_FIELDS=[
 {key:"brightness",names:["brightness","kecerahan"],min:0,max:200,base:100,unit:"%"},
 {key:"contrast",names:["contrast","kontras"],min:0,max:200,base:100,unit:"%"},
 {key:"saturation",names:["saturation","saturasi"],min:0,max:200,base:100,unit:"%"},
 {key:"warmth",names:["warmth","temperature","suhu","kehangatan"],min:-50,max:50,base:0,unit:""}
];
function photoPlan(text){
 const normalized=text.replace(/,/g,".");
 const out={};
 for(const field of PHOTO_FIELDS){
  const names=field.names.map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|");
  const by=new RegExp("(increase|raise|boost|decrease|lower|reduce|naikkan|tingkatkan|kurangi|turunkan)\\s+(?:"+names+")\\s+(?:by|sebesar)?\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*%?","i").exec(normalized);
  const to=new RegExp("(?:"+names+")\\s*(?:to|at|menjadi|ke)?\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*%?","i").exec(normalized);
  if(by){
   const delta=Math.abs(Number(by[2]));
   const subtract=/(?:decrease|lower|reduce|kurangi|turunkan)/i.test(by[1]);
   out[field.key]=clamp(field.base+(subtract?-delta:delta),field.min,field.max);
  }else if(to){out[field.key]=clamp(Number(to[1]),field.min,field.max);}
 }
 if(!Object.keys(out).length)throw new Error("Belum ada instruksi foto yang dikenali. Contoh: naikkan brightness 15%, contrast 112%, saturation 108%, warmth +8.");
 return {kind:"photo",settings:out};
}
function videoPlan(text){
 const normalized=text.replace(/,/g,".");
 const m=/(?:trim|cut|potong|pangkas)\\s+(?:the\\s+clip\\s+)?(?:from|dari)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:s|sec|seconds|detik)?\\s+(?:to|through|until|sampai|hingga|-)\\s+(\\d+(?:\\.\\d+)?)\\s*(?:s|sec|seconds|detik)?/i.exec(normalized);
 if(!m)throw new Error("Instruksi video belum dikenali. Contoh: potong dari 1.5 sampai 8 detik.");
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
  $("plan").textContent=(type==="photo"?"PHOTO EDIT PLAN\\n":"VIDEO EDIT PLAN\\n")+Object.entries(plan.settings).map(([k,v])=>k.toUpperCase()+": "+v+([ "brightness","contrast","saturation"].includes(k)?"%":k==="start"||k==="end"?" s":"")).join("\\n")+"\\n\\nNilai akan dimuat ke editor. Periksa kembali hasilnya sebelum ekspor.";
  $("details").textContent="Local-only settings · no media uploaded · no model inference · original file remains unchanged.";
  $("status").textContent="Edit plan created. Review the values, then open the editor.";
 }catch(error){latestUrl="";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");$("plan").textContent="No valid plan yet."; $("details").textContent="";$("status").textContent=error.message;}
}
$("analyze").addEventListener("click",build);
$("example").addEventListener("click",()=>{$("prompt").value=$("mediaType").value==="photo"?"Naikkan brightness 15%, contrast ke 112%, saturation 108%, warmth +6.":"Potong dari 1.5 sampai 8 detik.";build();});
$("clear").addEventListener("click",()=>{$("prompt").value="";latestUrl="";$("plan").textContent="Your edit plan will appear here.";$("details").textContent="No plan generated yet.";$("status").textContent="Cleared.";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");});
$("mediaType").addEventListener("change",()=>{$("prompt").placeholder=$("mediaType").value==="photo"?"Naikkan brightness 15%, contrast ke 112%, saturation 108%, warmth +6.":"Potong dari 1.5 sampai 8 detik.";latestUrl="";$("openEditor").href="#";$("openEditor").setAttribute("aria-disabled","true");});
$("openEditor").addEventListener("click",event=>{if(!latestUrl)event.preventDefault();});
})();