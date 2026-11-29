(()=>{
"use strict";
const $=id=>document.getElementById(id),video=$("video");
let file=null,url=null,duration=0,recording=false;
const MAX_BYTES=500*1024*1024,MIN_CLIP_SECONDS=.1;
function status(message){$("status").textContent=message;}
function fmt(value){return Number(value||0).toFixed(2)+" s";}
function update(){
 const start=+$("start").value,end=+$("end").value;
 $("startValue").textContent=fmt(start);$("endValue").textContent=fmt(end);
 const left=duration?start/duration*100:0,width=duration?Math.max(0,(end-start)/duration*100):100;
 $("selection").style.left=left+"%";$("selection").style.width=width+"%";
 $("export").disabled=!file||recording||end-start<MIN_CLIP_SECONDS;
 $("previewCut").disabled=!file||end-start<MIN_CLIP_SECONDS;
 $("videoFile").disabled=recording;
}
function cleanup(){if(url){URL.revokeObjectURL(url);url=null;}video.removeAttribute("src");video.load();}
$("videoFile").addEventListener("change",()=>{
 const next=$("videoFile").files?.[0];if(!next)return;
 if(!next.type.startsWith("video/")){status("Unsupported file type.");return;}
 if(next.size>MAX_BYTES){status("File exceeds the 500 MB safety limit.");return;}
 cleanup();file=next;url=URL.createObjectURL(file);video.src=url;video.hidden=false;status("Loading local clip metadata…");
});
video.addEventListener("loadedmetadata",()=>{
 duration=Number.isFinite(video.duration)?video.duration:0;
 if(!duration){status("This video has no supported finite duration.");return;}
 $("start").max=String(duration);$("end").max=String(duration);$("start").value="0";$("end").value=String(duration);
 $("start").disabled=false;$("end").disabled=false;
 $("meta").textContent=file.name+" · "+fmt(duration)+" · "+video.videoWidth+" × "+video.videoHeight;
 status("Clip ready. Set IN and OUT points, then preview or export.");update();
});
$("start").addEventListener("input",()=>{if(+$("start").value>+$("end").value-.1)$("end").value=String(Math.min(duration,+$("start").value+.1));update();});
$("end").addEventListener("input",()=>{if(+$("end").value<+$("start").value+.1)$("start").value=String(Math.max(0,+$("end").value-.1));update();});
$("previewCut").addEventListener("click",async()=>{
 const start=+$("start").value,end=+$("end").value;video.currentTime=start;
 try{await video.play();status("Previewing selected range…");}catch(error){status("Playback could not start: "+error.message);}
});
video.addEventListener("timeupdate",()=>{if(!recording&&video.currentTime>=+$("end").value&& !video.paused){video.pause();status("Preview range complete.");}});
$("export").addEventListener("click",async()=>{
 if(!file||recording)return;
 if(!video.captureStream||!window.MediaRecorder){status("This browser does not support local stream recording.");return;}
 const start=+$("start").value,end=+$("end").value;
 if(end-start<MIN_CLIP_SECONDS){status("Select at least 0.1 seconds.");return;}
 const stream=video.captureStream();
 if(!stream.getVideoTracks().length){status("Browser did not expose a video track.");return;}
 const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(type=>MediaRecorder.isTypeSupported(type));
 if(!mime){status("No supported WebM recording format was found.");return;}
 let recorder,chunks=[];
 try{
  recorder=new MediaRecorder(stream,{mimeType:mime});
  recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data);};
  recorder.onerror=event=>status("Recording error: "+(event.error?.message||"unknown error"));
  recorder.onstop=()=>{
   recording=false;stream.getTracks().forEach(track=>track.stop());update();
   const blob=new Blob(chunks,{type:mime}),downloadURL=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=downloadURL;a.download="zero-video-trim-"+Date.now()+".webm";a.click();
   setTimeout(()=>URL.revokeObjectURL(downloadURL),30000);
   status("Clip exported locally · "+(blob.size/1024/1024).toFixed(2)+" MB.");
  };
  recording=true;update();video.pause();
  if(Math.abs(video.currentTime-start)>.02){
   await new Promise((resolve,reject)=>{const ready=()=>{video.removeEventListener("seeked",ready);resolve();};const failed=()=>reject(new Error("Could not seek to trim start."));video.addEventListener("seeked",ready,{once:true});video.addEventListener("error",failed,{once:true});video.currentTime=start;});
  }
  recorder.start(250);await video.play();status("Recording selected range in this browser…");
  const stopAt=()=>{if(video.currentTime>=end){video.pause();if(recorder.state!=="inactive")recorder.stop();video.removeEventListener("timeupdate",stopAt);}};
  video.addEventListener("timeupdate",stopAt);
 }catch(error){recording=false;stream.getTracks().forEach(track=>track.stop());update();status("Export failed: "+error.message);}
});
window.addEventListener("pagehide",cleanup);
})();
