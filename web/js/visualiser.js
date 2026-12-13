'use strict';
(() => {
    const $ = id => document.getElementById(id);
    const hex = b => b.toString(16).toUpperCase().padStart(2, '0');
    const bits = b => b.toString(2).padStart(8, '0');
    const num = n => n.toLocaleString('en-GB');
    const integer = (n, min=0, max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= min && n <= max;
    const validBytes = a => Array.isArray(a) && a.every(b => integer(b, 0, 255));
    const assert = (condition, msg) => { if (!condition) throw new Error(msg); };
    let trace, events = [], cursor = 0, timer = null, audioUrl = null, importRequest = 0;
    let selectedBlock = 0, selectedByte = 0, selectedLine = -1, selectedSegment = -1;

    // Validate the structure before replacing an existing trace. This is not an
    // independent tape decoder or a cryptographic authentication of the trace.
    function validateTrace(t) {
        assert(t && t.schema_version === 1, 'Unsupported trace schema; use decoder v0.2.0.');
        const r = t.recording, p = t.program;
        assert(r && typeof r.filename === 'string' && integer(r.sample_rate, 22050) && integer(r.sample_count, 1) && r.waveform_scale === 1000, 'Invalid recording metadata.');
        assert(p && validBytes(p.bytes) && typeof p.listing === 'string' && Array.isArray(p.lines), 'Invalid program data.');
        assert(Array.isArray(t.blocks) && t.blocks.length > 0, 'No cassette blocks.');
        let offset = 0;
        t.blocks.forEach((b, i) => {
            assert(b && b.number === i && typeof b.name === 'string' && integer(b.load,0,0xffffffff) && integer(b.execute,0,0xffffffff) && integer(b.flags,0,255) && b.program_offset === offset && b.header_crc_valid === true && b.data_crc_valid === true, 'Invalid block metadata.');
            assert(validBytes(b.raw_bytes) && integer(b.payload_offset,1) && integer(b.payload_length,1,256) && b.payload_offset + b.payload_length + 2 <= b.raw_bytes.length, 'Invalid cassette payload.');
            assert(Array.isArray(b.frame_boundaries) && b.frame_boundaries.length === b.raw_bytes.length && b.frame_boundaries.every(f => Array.isArray(f) && f.length === 11 && f.every((s,j) => integer(s,0,r.sample_count-1) && (!j || s > f[j-1]))), 'Invalid frame boundaries.');
            for (const w of [b.waveform,b.payload_waveform]) {
                assert(w && integer(w.start_sample,0,r.sample_count-1) && Array.isArray(w.samples) && w.samples.length > 1 && w.start_sample+w.samples.length <= r.sample_count && w.samples.every(v => integer(v,-1000,1000)), 'Invalid waveform samples.');
            }
            assert(b.raw_bytes.slice(b.payload_offset,b.payload_offset+b.payload_length).every((v,j) => v === p.bytes[offset+j]), 'Payload does not match the recovered program.');
            offset += b.payload_length;
        });
        assert(offset === p.bytes.length, 'Program length does not match cassette blocks.');
        let lineOffset = 0, last = -1;
        for (const l of p.lines) {
            assert(l && integer(l.number,0,32767) && l.number > last && l.offset === lineOffset && integer(l.length,4,255) && l.offset+l.length <= p.bytes.length && typeof l.source === 'string' && Array.isArray(l.segments), 'Invalid BASIC line.');
            let segmentOffset = l.offset+4;
            for (const s of l.segments) {
                assert(s && s.offset === segmentOffset && integer(s.length,1,4) && s.offset+s.length <= l.offset+l.length && ['character','token','line_reference'].includes(s.kind) && typeof s.text === 'string', 'Invalid BASIC token mapping.');
                segmentOffset += s.length;
            }
            const body = l.segments.map(s=>s.text).join('');
            assert(segmentOffset === l.offset+l.length && l.source === String(l.number)+(body.startsWith(' ')?'':' ')+body && [...l.source].every(c=>c.charCodeAt(0)<=255), 'Incomplete BASIC line mapping.');
            assert(p.bytes[l.offset]===13 && p.bytes[l.offset+1]*256+p.bytes[l.offset+2]===l.number && p.bytes[l.offset+3]===l.length, 'Invalid stored BASIC line header.');
            lineOffset += l.length; last = l.number;
        }
        assert(lineOffset+2 === p.bytes.length && p.bytes[lineOffset] === 13 && p.bytes[lineOffset+1] === 255 && p.listing === p.lines.map(l => l.source+'\n').join(''), 'Incomplete BASIC program.');
        return t;
    }

    function stop() {
        if (timer !== null) clearInterval(timer);
        timer = null;
        $('play').textContent = 'Play';
    }
    function clearAudio(resetInput=true) {
        $('audio').pause(); $('audio').removeAttribute('src'); $('audio').load(); $('audio').hidden = true;
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = null; if(resetInput) $('audio-file').value = '';
    }
    function showError(msg='') { $('error').textContent = msg; $('error').hidden = !msg; }
    function enablePlayback(enabled) {
        for (const id of ['play','prev','next','reset','speed','position']) $(id).disabled=!enabled;
        document.querySelectorAll('[data-stage]').forEach(el=>el.disabled=!enabled);
    }
    function clearRecording(message='Choose a WAV file, JSON trace or the Asteroid sample.') {
        stop(); clearAudio(); trace=null; events=[]; cursor=0;
        selectedBlock=selectedByte=0; selectedLine=selectedSegment=-1;
        for (const id of ['name','blocks','crc','bytes','lines']) $(id).textContent='—';
        for (const id of ['wave','bits','block-list','raw-bytes','token-map','listing','current-line','frame-label','wave-caption','binary','hex','block-label','block-meta','block-status','line-label','token-detail','source-count','position-label']) $(id).replaceChildren();
        $('token-description').textContent='No recording loaded.';
        $('position').max=0; $('position').value=0; $('download').disabled=true;
        document.querySelectorAll('[data-stage]').forEach(el=>el.removeAttribute('aria-current'));
        enablePlayback(false); showError(); $('load-status').textContent=message;
    }
    function load(t) {
        const checked = validateTrace(t);
        stop(); clearAudio(); trace = checked; events = [];
        trace.blocks.forEach((b,i) => {
            // Play the sync frame and eight real payload frames per block.
            events.push({stage:'signal', block:i, byte:0});
            for (let j=0; j<Math.min(8,b.payload_length); j++) events.push({stage:'signal',block:i,byte:b.payload_offset+j});
        });
        trace.blocks.forEach((b,i) => events.push({stage:'block',block:i,byte:b.payload_offset}));
        trace.program.lines.forEach((l,i) => events.push({stage:'basic',line:i}));
        events.push({stage:'basic',line:trace.program.lines.length,complete:true});
        $('name').textContent = trace.blocks[0].name;
        $('blocks').textContent = num(trace.blocks.length);
        $('crc').textContent = num(trace.blocks.length*2)+' / '+num(trace.blocks.length*2);
        $('bytes').textContent = num(trace.program.bytes.length);
        $('lines').textContent = num(trace.program.lines.length);
        $('position').max = events.length-1;
        $('download').disabled = true;
        selectedBlock = selectedByte = 0; selectedLine = selectedSegment = -1;
        enablePlayback(true); showError(); $('load-status').textContent='Ready: '+trace.recording.filename; seek(0);
    }
    function makeButton(text, onClick, className='', title='') {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = text; button.className = className;
        if (title) button.title = title;
        button.addEventListener('click', onClick); return button;
    }
    function svg(tag, attributes) {
        const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attributes).forEach(([k,v]) => element.setAttribute(k,v));
        return element;
    }
    function renderSignal() {
        const b = trace.blocks[selectedBlock], value = b.raw_bytes[selectedByte], f = b.frame_boundaries[selectedByte];
        const serial = [0, ...Array.from({length:8},(_,i)=>(value>>i)&1), 1];
        $('frame-label').textContent = `Block ${b.number} · byte ${selectedByte}`;
        const wave = $('wave'); wave.replaceChildren();
        const width=800, h=180, span=f[10]-f[0], x=s=>(s-f[0])*width/span;
        for(let i=0;i<10;i++) {
            wave.append(svg('rect',{x:x(f[i]),y:0,width:x(f[i+1])-x(f[i]),height:h,fill:serial[i]?'#203e30':'#16303b',opacity:'.65'}));
            wave.append(svg('line',{x1:x(f[i]),x2:x(f[i]),y1:0,y2:h,stroke:'#6d9581','stroke-width':'.8'}));
            const label=svg('text',{x:(x(f[i])+x(f[i+1]))/2,y:16,fill:'#dcebe1','font-size':'12','text-anchor':'middle'}); label.textContent=serial[i]?'2400':'1200';wave.append(label);
        }
        wave.append(svg('line',{x1:0,x2:width,y1:95,y2:95,stroke:'#58766b','stroke-width':'.8'}));
        const excerpt=[b.waveform,b.payload_waveform].find(w=>f[0]>=w.start_sample && f[10]<w.start_sample+w.samples.length);
        if (excerpt) {
            const start=f[0]-excerpt.start_sample, end=f[10]-excerpt.start_sample;
            const points=excerpt.samples.slice(start,end+1).map((v,i)=>`${(i*width/span).toFixed(2)},${(95-v*.069).toFixed(2)}`).join(' ');
            wave.append(svg('polyline',{points,fill:'none',stroke:'#89e6a6','stroke-width':'2','stroke-linejoin':'round'}));
            $('wave-caption').textContent=`Actual normalised PCM samples · ${(f[0]/trace.recording.sample_rate).toFixed(4)} s · ${(span/trace.recording.sample_rate*1000).toFixed(2)} ms. Frequency labels are nominal classifications.`;
        } else {
            const label=svg('text',{x:400,y:98,fill:'#abc3ba','font-size':'15','text-anchor':'middle'});label.textContent='Frame timing retained; waveform excerpt not stored.';wave.append(label);
            $('wave-caption').textContent=`Actual decoded bit boundaries at ${(f[0]/trace.recording.sample_rate).toFixed(4)} s. No synthetic waveform is substituted.`;
        }
        $('bits').replaceChildren(...serial.map((v,i)=>{
            const cell=document.createElement('div');cell.className='bit'+(i===0||i===9?' framing':'');cell.style.setProperty('--i',i);
            const label=document.createElement('small');label.textContent=i===0?'START':i===9?'STOP':'D'+(i-1);cell.append(label,document.createTextNode(v));return cell;
        }));
        $('binary').textContent=bits(value);$('hex').textContent='&'+hex(value);
    }
    function renderBlock() {
        const b=trace.blocks[selectedBlock];
        $('block-label').textContent=`${b.number+1} / ${trace.blocks.length}`;
        $('block-meta').textContent=`${b.name} · load &${b.load.toString(16).toUpperCase().padStart(8,'0')} · exec &${b.execute.toString(16).toUpperCase().padStart(8,'0')} · ${b.payload_length} payload bytes · program offset ${b.program_offset}`;
        $('block-list').replaceChildren(...trace.blocks.map((block,i)=>{
            const btn=makeButton(String(block.number),()=>{stop();seek(events.findIndex(e=>e.stage==='block'&&e.block===i));},'',`Select block ${block.number}`);btn.setAttribute('aria-pressed',i===selectedBlock);return btn;
        }));
        $('block-status').textContent='✓ Header CRC passed  ·  ✓ Data CRC passed'+(b.flags&128?'  ·  Final block':'');
        const raw=$('raw-bytes'), oldScroll=raw.scrollTop;raw.replaceChildren(...b.raw_bytes.map((v,i)=>{
            const cls=i<b.payload_offset?'header':i<b.payload_offset+b.payload_length?'payload':i<b.payload_offset+b.payload_length+2?'crc':'trailing';
            const btn=makeButton(hex(v),()=>{stop();selectedByte=i;renderSignal();highlightByte();},cls,`Byte ${i}: &${hex(v)} (${cls})`);btn.setAttribute('aria-pressed',i===selectedByte);return btn;
        }));raw.scrollTop=oldScroll;highlightByte();
    }
    function highlightByte() {
        const raw=$('raw-bytes');Array.from(raw.children).forEach((el,i)=>el.setAttribute('aria-pressed',i===selectedByte));
        const child=raw.children[selectedByte];if(child){const top=child.offsetTop-raw.offsetTop;if(top<raw.scrollTop||top+child.offsetHeight>raw.scrollTop+raw.clientHeight)raw.scrollTop=Math.max(0,top-15);}
    }
    function inspectSegment(i, refresh=true) {
        const line=trace.program.lines[selectedLine];if(!line||!line.segments[i])return;
        selectedSegment=i;const s=line.segments[i], bytes=trace.program.bytes.slice(s.offset,s.offset+s.length);
        $('token-detail').textContent=`Offset ${s.offset} · ${s.kind.replace('_',' ')} · ${bytes.map(bits).join(' ')} → ${bytes.map(v=>'&'+hex(v)).join(' ')} → ${JSON.stringify(s.text)}`;
        const blockIndex=trace.blocks.findIndex(b=>s.offset>=b.program_offset&&s.offset<b.program_offset+b.payload_length);
        if(blockIndex>=0){selectedBlock=blockIndex;const b=trace.blocks[blockIndex];selectedByte=b.payload_offset+s.offset-b.program_offset;if(refresh){renderSignal();renderBlock();}}
        Array.from($('token-map').children).forEach((el,j)=>el.setAttribute('aria-pressed',i===j));
    }
    function renderLine(index) {
        const lines=trace.program.lines;selectedLine=index;selectedSegment=-1;
        $('token-map').replaceChildren();$('token-detail').textContent='';
        const line=lines[index];
        $('line-label').textContent=line?`Line ${line.number}`:index>=lines.length?'Complete':'Awaiting program';
        $('current-line').textContent=line?line.source:'';
        // Restart line reveal animation without changing the text.
        $('current-line').style.animation='none';void $('current-line').offsetWidth;$('current-line').style.animation='';
        if(line){
            $('token-description').textContent=`Stored line at byte ${line.offset} · ${line.length} bytes including its four-byte header. Select an emitted token or character.`;
            $('token-map').replaceChildren(...line.segments.map((s,i)=>makeButton(s.text===' '?'␠':s.text,()=>{stop();inspectSegment(i);},s.kind,`Inspect ${s.kind} at byte ${s.offset}`)));
            const first=line.segments.findIndex(s=>s.kind==='token'||s.kind==='line_reference');
            if(line.segments.length)inspectSegment(first>=0?first:0,false);
        }else $('token-description').textContent=index>=lines.length?'All stored BASIC lines have been recovered.':'The recovered bytes become BBC BASIC source lines after cassette validation.';
        const count=Math.max(0,Math.min(index+1,lines.length));
        $('listing').textContent=lines.slice(0,count).map(l=>l.source).join('\n')+(count?'\n':'');
        $('listing').scrollTop=$('listing').scrollHeight;
        $('source-count').textContent=`${count} / ${lines.length} lines`;
        $('download').disabled=index<lines.length;
    }
    function seek(index) {
        if (!trace || !events.length) return;
        cursor=Math.max(0,Math.min(index,events.length-1));const event=events[cursor];
        if(event.stage==='basic'){
            if(event.complete){renderLine(trace.program.lines.length);}else{renderLine(event.line);}
            renderSignal();renderBlock();
        }else{
            selectedBlock=event.block;selectedByte=event.byte;renderLine(-1);renderSignal();renderBlock();
        }
        $('position').value=cursor;$('position-label').textContent=`${cursor+1} / ${events.length}`;
        $('prev').disabled=cursor===0;$('next').disabled=cursor===events.length-1;
        document.querySelectorAll('[data-stage]').forEach(el=>el.setAttribute('aria-current',el.dataset.stage===event.stage));
        if(cursor===events.length-1)stop();
    }
    function play() {
        if (!trace || !events.length) return;
        if(timer!==null){stop();return;}
        if(cursor===events.length-1)seek(0);
        $('play').textContent='Pause';timer=setInterval(()=>seek(cursor+1),Number($('speed').value));
    }
    $('play').addEventListener('click',play);
    $('prev').addEventListener('click',()=>{stop();seek(cursor-1);});
    $('next').addEventListener('click',()=>{stop();seek(cursor+1);});
    $('reset').addEventListener('click',()=>{stop();seek(0);});
    $('speed').addEventListener('change',()=>{if(timer!==null){stop();play();}});
    $('position').addEventListener('input',()=>{stop();seek(Number($('position').value));});
    document.querySelectorAll('[data-stage]').forEach(el=>el.addEventListener('click',()=>{stop();seek(events.findIndex(e=>e.stage===el.dataset.stage));}));
    $('clear').addEventListener('click',()=>{importRequest++;$('trace-file').value='';clearRecording();});
    $('sample').addEventListener('click',()=>{importRequest++;$('trace-file').value='';load(window.ASTEROID_TRACE);});
    $('trace-file').addEventListener('change',async()=>{
        const file=$('trace-file').files[0];const request=++importRequest;if(!file)return;
        try{assert(file.size<=30*1024*1024,'Trace exceeds the 30 MB browser limit.');const data=JSON.parse(await file.text());if(request===importRequest)load(data);}
        catch(e){if(request===importRequest){stop();showError('Could not open trace: '+e.message);}}
    });
    $('audio-file').addEventListener('change',async()=>{
        const file=$('audio-file').files[0];if(!file)return;
        const request=++importRequest;
        $('trace-file').value='';clearRecording('Decoding '+file.name+'…');
        try {
            assert(file.size<=AcornWavDecoder.MAX_FILE,'WAV exceeds the 32 MiB limit.');
            const buffer=await file.arrayBuffer();
            // Yield to the browser before the bounded synchronous decode.
            await new Promise(resolve=>setTimeout(resolve,0));
            if(request!==importRequest)return;
            const data=AcornWavDecoder.decode(buffer,file.name);
            if(request!==importRequest)return;
            load(data);audioUrl=URL.createObjectURL(file);$('audio').src=audioUrl;$('audio').hidden=false;
        } catch(e) {
            if(request===importRequest){clearRecording('No valid recording loaded.');showError('Could not decode WAV: '+e.message);}
        }
    });
    $('download').addEventListener('click',()=>{
        if(!trace||$('download').disabled)return;
        const bytes=Uint8Array.from(trace.program.listing,c=>c.charCodeAt(0)&255);
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=trace.blocks[0].name.replace(/[^a-zA-Z0-9_-]/g,'_')+'.bas';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    load(window.ASTEROID_TRACE);
})();
