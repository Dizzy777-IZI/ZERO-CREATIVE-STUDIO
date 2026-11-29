(()=>{
"use strict";
const $=id=>document.getElementById(id),video=$("video");
let file=null,url=null,duration=0,recording=false,activeRecorder=null,activeStream=null,exportAborted=false;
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
function stopTracks(){
 if(activeStream){activeStream.getTracks().forEach(track=>track.stop());activeStream=null;}
}
function cleanup(abortRecording=true){
 if(abortRecording&&activeRecorder&&activeRecorder.state!=="inactive"){
  exportAborted=true;
  try{activeRecorder.stop();}catch{}
 }
 stopTracks();
 if(url){URL.revokeObjectURL(url);url=null;}
 video.pause();video.removeAttribute("src");video.load();
}
$("videoFile").addEventListener("change",()=>{
 const next=$("videoFile").files?.[0];if(!next)return;
 if(!next.type.startsWith("video/")||next.size>MAX_BYTES){
  cleanup();file=null;duration=0;$("start").disabled=true;$("end").disabled=true;update();
  status(!next.type.startsWith("video/")?"Unsupported file type.":"File exceeds the 500 MB safety limit.");return;
 }
 cleanup();file=next;duration=0;$("start").disabled=true;$("end").disabled=true;
 url=URL.createObjectURL(file);video.src=url;video.hidden=false;status("Loading local clip metadata…");
});
function applyMetadata(){
 const seekEnd=video.seekable.length?video.seekable.end(video.seekable.length-1):0;
 const bufferEnd=video.buffered.length?video.buffered.end(video.buffered.length-1):0;
 const resolved=Number.isFinite(video.duration)&&video.duration>0?video.duration:Math.max(seekEnd,bufferEnd);
 if(!Number.isFinite(resolved)||resolved<=0){status("Reading clip duration…");return false;}
 duration=resolved;
 $("start").max=String(duration);$("end").max=String(duration);$("start").value="0";$("end").value=String(duration);
 $("start").disabled=false;$("end").disabled=false;
 const promptParams=new URLSearchParams(location.search);
 const requestedStart=Number(promptParams.get("start")),requestedEnd=Number(promptParams.get("end"));
 if(promptParams.has("start")&&promptParams.has("end")&&Number.isFinite(requestedStart)&&Number.isFinite(requestedEnd)&&requestedStart>=0&&requestedEnd<=duration&&requestedEnd-requestedStart>=MIN_CLIP_SECONDS){
  $("start").value=String(requestedStart);$("end").value=String(requestedEnd);
  $("start").dispatchEvent(new Event("input",{bubbles:true}));$("end").dispatchEvent(new Event("input",{bubbles:true}));
 }
 $("meta").textContent=file.name+" · "+fmt(duration)+" · "+video.videoWidth+" × "+video.videoHeight;
 status("Clip ready. Review IN/OUT points, then preview or export.");update();return true;
}
video.addEventListener("loadedmetadata",()=>{if(!video.videoWidth||!video.videoHeight){status("This video has no supported dimensions.");file=null;update();return;}applyMetadata();});
video.addEventListener("durationchange",()=>{if(file&&duration===0)applyMetadata();});
video.addEventListener("loadeddata",()=>{if(file&&duration===0)applyMetadata();});
video.addEventListener("progress",()=>{if(file&&duration===0)applyMetadata();});
video.addEventListener("error",()=>{if(file){status("The browser could not decode this video. Try MP4 or WebM.");file=null;update();}});
$("start").addEventListener("input",()=>{if(+$("start").value>+$("end").value-.1)$("end").value=String(Math.min(duration,+$("start").value+.1));update();});
$("end").addEventListener("input",()=>{if(+$("end").value<+$("start").value+.1)$("start").value=String(Math.max(0,+$("end").value-.1));update();});
$("previewCut").addEventListener("click",async()=>{
 const start=+$("start").value,end=+$("end").value;video.currentTime=start;
 try{await video.play();status("Previewing selected range…");}catch(error){status("Playback could not start: "+error.message);}
});
video.addEventListener("timeupdate",()=>{if(!recording&&video.currentTime>=+$("end").value&&!video.paused){video.pause();status("Preview range complete.");}});
$("export").addEventListener("click",async()=>{
 if(!file||recording)return;
 if(!video.captureStream||!window.MediaRecorder){status("This browser does not support local stream recording.");return;}
 const start=+$("start").value,end=+$("end").value;
 if(end-start<MIN_CLIP_SECONDS){status("Select at least 0.1 seconds.");return;}
 const stream=video.captureStream();activeStream=stream;
 if(!stream.getVideoTracks().length){stopTracks();status("Browser did not expose a video track.");return;}
 const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(type=>MediaRecorder.isTypeSupported(type));
 if(!mime){stopTracks();status("No supported WebM recording format was found.");return;}
 let chunks=[],stopAt;
 try{
  const recorder=new MediaRecorder(stream,{mimeType:mime});activeRecorder=recorder;exportAborted=false;
  recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data);};
  recorder.onerror=event=>{
   exportAborted=true;status("Recording error: "+(event.error?.message||"unknown error"));
   if(recorder.state!=="inactive")recorder.stop();
  };
  recorder.onstop=()=>{
   recording=false;activeRecorder=null;stopTracks();update();
   if(exportAborted){chunks=[];return;}
   const blob=new Blob(chunks,{type:mime});chunks=[];
   if(!blob.size){status("Export produced an empty file. Try another clip or browser.");return;}
   const downloadURL=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=downloadURL;a.download="zero-video-trim-"+Date.now()+".webm";a.click();
   setTimeout(()=>URL.revokeObjectURL(downloadURL),30000);
   status("Clip exported locally · "+(blob.size/1024/1024).toFixed(2)+" MB.");
  };
  recording=true;update();video.pause();
  if(Math.abs(video.currentTime-start)>.02){
   await new Promise((resolve,reject)=>{
    const ready=()=>{video.removeEventListener("seeked",ready);video.removeEventListener("error",failed);resolve();};
    const failed=()=>{video.removeEventListener("seeked",ready);reject(new Error("Could not seek to trim start."));};
    video.addEventListener("seeked",ready,{once:true});video.addEventListener("error",failed,{once:true});video.currentTime=start;
   });
  }
  stopAt=()=>{
   if(video.currentTime>=end||video.ended){
    video.pause();video.removeEventListener("timeupdate",stopAt);video.removeEventListener("ended",stopAt);
    if(recorder.state!=="inactive")recorder.stop();
   }
  };
  video.addEventListener("timeupdate",stopAt);video.addEventListener("ended",stopAt);
  recorder.start(250);await video.play();status("Recording selected range in this browser…");
 }catch(error){
  exportAborted=true;
  if(stopAt){video.removeEventListener("timeupdate",stopAt);video.removeEventListener("ended",stopAt);}
  if(activeRecorder&&activeRecorder.state!=="inactive"){try{activeRecorder.stop();}catch{}}
  else{recording=false;activeRecorder=null;stopTracks();update();}
  status("Export failed: "+error.message);
 }
});
window.addEventListener("pagehide",()=>cleanup(true));
})();