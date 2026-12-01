import { classifyLas, exportEditedLas } from './classification.js';
import { createLandXmlSurface } from './landxml-ground.js';

let controller = null;
let closeRequested = false;
const storagePrefix = 'survey-cloud-classification-';
const temporaryLifetime = 24 * 60 * 60 * 1000;
const binaryType = 'application/octet-stream';
const memoryDownloadLimit = 64 * 1024 ** 2;

async function expiredExports(directory) {
  const expiresBefore = Date.now() - temporaryLifetime;
  for await (const [key] of directory.entries()) {
    const match = /^survey-cloud-classification-(\d{13})-[a-f0-9-]+\.las$/.exec(key);
    if (match && Number(match[1]) < expiresBefore) await directory.removeEntry(key).catch(() => {});
  }
}

self.onmessage = async ({data}) => {
  if (data.type === 'close') {
    closeRequested = true;
    if (!controller) self.close();
    return;
  }
  if (data.type === 'cancel') {
    controller?.abort();
    return;
  }
  if (controller || data.type !== 'run') return;
  controller = new AbortController();
  const {signal} = controller;
  let directory, name, stream, committed = false, reported = false;
  const buffers = [];
  let bufferedBytes=0;

  try {
    if (data.surface) {
      const {file,result}=await createLandXmlSurface(data.input,data.surface,{
        progress:progress=>self.postMessage({type:'progress',...progress}),signal,
      });
      self.postMessage({type:'done',file,result},[result.positions.buffer,result.indices.buffer]);
      return;
    }
    if (data.previewOnly) {
      // Large automatic jobs can classify before the user chooses where to save.
    } else if (data.destination) {
      stream = await data.destination.createWritable();
    } else if (data.input.source.size > memoryDownloadLimit) {
      try {
        directory = await navigator.storage.getDirectory();
        await expiredExports(directory).catch(() => {});
        name = `${storagePrefix}${Date.now()}-${crypto.randomUUID()}.las`;
        const handle = await directory.getFileHandle(name, {create:true});
        stream = await handle.createWritable();
      } catch (error) {
        if (directory && name) await directory.removeEntry(name).catch(() => {});
        if (!data.input.exportCodes&&data.input.source.size>256*1024**2) {
          throw new Error('Large LAS export needs browser storage or the Save directly to disk option.');
        }
      }
    }
    signal.throwIfAborted();
    const run = data.editOnly ? exportEditedLas : classifyLas;
    const result = await run(data.input, {
      write: bytes => {
        if(data.previewOnly)return;
        if(stream)return stream.write(bytes);
        bufferedBytes+=bytes.byteLength??bytes.size;
        if(bufferedBytes>256*1024**2)throw new Error('Use Save directly to disk for this export.');
        buffers.push(bytes);
      },
      patchHeader: header=>stream?stream.write({type:'write',position:0,data:header}):buffers[0]=header,
      progress: progress => self.postMessage({type:'progress', ...progress}),
      signal,
    });
    if (stream) {
      await stream.close();
      committed = true;
    }
    if (!data.destination) signal.throwIfAborted();
    let file, storageKey;
    if (!data.destination && !data.previewOnly) {
      if (!stream) {
        file = new Blob(buffers, {type:binaryType});
      } else {
        const stored = await (await directory.getFileHandle(name)).getFile();
        if (stored.size <= memoryDownloadLimit) {
          // Keep small downloads independent of the worker's on-disk file handle.
          file = new Blob([await stored.arrayBuffer()], {type:binaryType});
          await directory.removeEntry(name).catch(() => {});
        } else {
          file = stored.slice(0,stored.size,binaryType);
          storageKey = name;
        }
      }
    }
    if (!data.destination) signal.throwIfAborted();
    self.postMessage({type:'done', file, previewOnly:data.previewOnly, savedName:data.destination?.name, storageKey, result},
      result.positions ? [result.positions.buffer,result.classes.buffer] : []);
    reported = true;
  } catch (error) {
    if (stream && !committed) await stream.abort().catch(() => {});
    const message = error.name === 'QuotaExceededError' && !data.destination
      ? 'Browser storage is full. Select Save directly to disk or free browser storage and retry.'
      : error.message;
    self.postMessage({type:signal.aborted ? 'cancelled' : 'error', message});
  } finally {
    if (!reported && directory && name) await directory.removeEntry(name).catch(() => {});
    controller = null;
    if (closeRequested) self.close();
  }
};
