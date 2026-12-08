import { pipeline, AutoProcessor, AutoModelForImageTextToText, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const models = {
 chat: ['text-generation', 'onnx-community/Qwen3-0.6B-ONNX'],
 speech: ['automatic-speech-recognition', 'onnx-community/whisper-tiny'],
 vision: ['image-text-to-text', 'onnx-community/FastVLM-0.5B-ONNX'],
 search: ['feature-extraction', 'onnx-community/Qwen3-Embedding-0.6B-ONNX']
};
let loaded = {}, current = null;
const notify = (type, data={}) => postMessage({type,...data});
async function getModel(id) {
 if (loaded[id]) return loaded[id];
 if (current && current !== id) { for (const v of Object.values(loaded)) { try { await (v.model || v).dispose(); } catch {} } loaded = {}; }
 current = id;
 const [task, model] = models[id];
 const progress_callback = x => { if (x.status === 'progress') notify('progress', {message: `${id}: ${x.file || 'model'} ${Math.round(x.progress || 0)}%`}); else if (x.status === 'initiate') notify('progress', {message:`Downloading ${id}: ${x.file || 'model'}…`}); };
 if (id === 'vision') {
   const processor = await AutoProcessor.from_pretrained(model, {progress_callback});
   const net = await AutoModelForImageTextToText.from_pretrained(model, {dtype: {embed_tokens:'fp16', vision_encoder:'q4', decoder_model_merged:'q4'}, progress_callback});
   return loaded[id] = {processor, model:net};
 }
 const options = {progress_callback};
 if (id === 'chat') { if (!navigator.gpu) throw Error('Chat requires a WebGPU-capable browser and GPU.'); options.device='webgpu'; options.dtype='q4f16'; }
 if (id === 'search') options.dtype='q8';
 return loaded[id] = await pipeline(task, model, options);
}
onmessage = async ({data}) => {
 try {
  const {id, action} = data; notify('progress',{message:`Loading ${id} model…`});
  const m = await getModel(id);
  if (action === 'install') return notify('done',{result:`${id} ready and cached.`});
  notify('progress',{message:`Running ${id} locally…`}); let result;
  if (id === 'chat') {
   const out = await m([{role:'system',content:'You are a helpful assistant.'},{role:'user',content:data.text}], {max_new_tokens:256, do_sample:false});
   const generated=out[0].generated_text; result=Array.isArray(generated) ? generated.at(-1).content : generated;
  } else if (id === 'speech') {
   const out=await m(data.audio,{chunk_length_s:30,stride_length_s:5,task:'transcribe'}); result=out.text;
  } else if (id === 'vision') {
   const image=await RawImage.fromBlob(data.file);
   const prompt=m.processor.apply_chat_template([{role:'user',content:`<image>${data.text || 'Describe this image in detail.'}`}],{add_generation_prompt:true});
   const inputs=await m.processor(image,prompt,{add_special_tokens:false});
   const ids=await m.model.generate({...inputs,max_new_tokens:256,do_sample:false});
   result=m.processor.batch_decode(ids.slice(null,[inputs.input_ids.dims.at(-1),null]),{skip_special_tokens:true})[0];
  } else {
   const docs=data.documents.split(/\n+/).map(x=>x.trim()).filter(Boolean); if(!docs.length) throw Error('Add at least one document line.');
   const task='Given a web search query, retrieve relevant passages that answer the query';
   const vectors=await m([`Instruct: ${task}\nQuery:${data.text}`, ...docs],{pooling:'last_token',normalize:true});
   const rows=vectors.tolist(), query=rows[0];
   result=docs.map((text,i)=>({text, score:rows[i+1].reduce((s,v,j)=>s+v*query[j],0)})).sort((a,b)=>b.score-a.score).map(x=>`${x.score.toFixed(3)}  ${x.text}`).join('\n\n');
  }
  notify('done',{result});
 } catch(e) { notify('error',{message:e.message || String(e)}); }
};
