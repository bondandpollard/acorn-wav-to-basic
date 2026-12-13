'use strict';
/* Independent browser port of the Python reference decoder. No runtime dependencies. */
(function(root) {
    const fail = message => { throw new Error(message); };
    const TOKENS = ('AND DIV EOR MOD OR ERROR LINE OFF STEP SPC TAB( ELSE THEN '+
        'LINE_NUMBER OPENIN PTR PAGE TIME LOMEM HIMEM ABS ACS ADVAL ASC ASN '+
        'ATN BGET COS COUNT DEG ERL ERR EVAL EXP EXT FALSE FN GET INKEY '+
        'INSTR( INT LEN LN LOG NOT OPENUP OPENOUT PI POINT( POS RAD RND SGN '+
        'SIN SQR TAN TO TRUE USR VAL VPOS CHR$ GET$ INKEY$ LEFT$( MID$( '+
        'RIGHT$( STR$ STRING$( EOF AUTO DELETE LOAD LIST NEW OLD RENUMBER '+
        'SAVE EDIT PTR PAGE TIME LOMEM HIMEM SOUND BPUT CALL CHAIN CLEAR '+
        'CLOSE CLG CLS DATA DEF DIM DRAW END ENDPROC ENVELOPE FOR GOSUB '+
        'GOTO GCOL IF INPUT LET LOCAL MODE MOVE NEXT ON VDU PLOT PRINT PROC '+
        'READ REM REPEAT REPORT RESTORE RETURN RUN STOP COLOUR TRACE UNTIL '+
        'WIDTH OSCLI').split(' ');
    const MAX_FILE = 32 * 1024 * 1024, MAX_SAMPLES = 16000000;
    function readWav(buffer) {
        const d = new DataView(buffer), size=d.byteLength;
        const tag = i => String.fromCharCode(...new Uint8Array(buffer,i,4));
        if(size>MAX_FILE) fail('WAV exceeds the 32 MiB limit.');
        if(size<12 || tag(0)!=='RIFF' || tag(8)!=='WAVE') fail('Expected an uncompressed RIFF/WAVE recording.');
        const end=d.getUint32(4,true)+8;
        if(end>size || end<12) fail('Truncated WAV container.');
        let fmt, data;
        for(let i=12;i+8<=end;) {
            const id=tag(i), n=d.getUint32(i+4,true), p=i+8;
            if(p+n>end) fail('Truncated WAV chunk.');
            if(id==='fmt ' && !fmt) {
                if(n<16) fail('Invalid WAV format chunk.');
                fmt={type:d.getUint16(p,true), channels:d.getUint16(p+2,true),rate:d.getUint32(p+4,true),align:d.getUint16(p+12,true),bits:d.getUint16(p+14,true)};
            } else if(id==='data' && !data) data={p,n};
            i=p+n+(n%2);
        }
        if(!fmt || !data || fmt.type!==1 || ![1,2].includes(fmt.channels) || ![8,16].includes(fmt.bits) || fmt.rate<22050 || fmt.rate>192000 || fmt.align!==fmt.channels*fmt.bits/8) fail('Use 8- or 16-bit PCM, mono or stereo, at 22,050–192,000 Hz.');
        if(data.n%fmt.align) fail('Incomplete PCM sample frame.');
        const count=data.n/fmt.align;
        if(count<fmt.rate/10 || count>MAX_SAMPLES) fail('Recording is too short or exceeds the 16 million sample limit.');
        const x=new Float64Array(count);
        for(let i=0,p=data.p;i<count;i++,p+=fmt.align) x[i]=fmt.bits===8?d.getUint8(p)-128:d.getInt16(p,true);
        return {x,rate:fmt.rate};
    }
    // Bilinear transform of the order-2 Butterworth band-pass prototype.
    // Pair each digital pole with its conjugate; normalise at the warped centre.
    function sections(rate) {
        const low=Math.tan(Math.PI*650/rate), high=Math.tan(Math.PI*3500/rate), bw=high-low, centre=Math.sqrt(low*high);
        const pr=-bw/Math.SQRT2, pi=bw/Math.SQRT2;
        const dr=pr*pr-pi*pi-4*centre*centre, di=2*pr*pi;
        const mag=Math.hypot(dr,di), sr=Math.sqrt((mag+dr)/2), si=Math.sign(di)*Math.sqrt((mag-dr)/2);
        const omega=2*Math.atan(centre), c=Math.cos(omega), s=Math.sin(omega);
        return [1,-1].map(sign=>{
            const a=(pr+sign*sr)/2,b=(pi+sign*si)/2, den=(1-a)**2+b*b;
            const zr=(1-a*a-b*b)/den, zi=2*b/den;
            const a1=-2*zr,a2=zr*zr+zi*zi;
            const gain=Math.hypot(1+a1*c+a2*Math.cos(2*omega),-a1*s-a2*Math.sin(2*omega))/(2*s);
            return {b0:gain,b2:-gain,a1,a2};
        });
    }
    function bandpass(x,rate) {
        // Odd reflection at both ends, forward/backward filtering (zero phase).
        const pad=15, y=new Float64Array(x.length+2*pad);
        for(let i=0;i<pad;i++) {y[i]=2*x[0]-x[pad-i]; y[pad+x.length+i]=2*x[x.length-1]-x[x.length-2-i];}
        y.set(x,pad);
        const sos=sections(rate);
        function pass(reverse) {
            for(const {b0,b2,a1,a2} of sos) {
                const first=y[reverse?y.length-1:0];
                let z1=-b0*first,z2=b2*first;
                for(let j=0;j<y.length;j++) {const i=reverse?y.length-1-j:j,v=y[i],out=b0*v+z1;z1=-a1*out+z2;z2=b2*v-a2*out;y[i]=out;}
            }
        }
        pass(false);pass(true);return y.subarray(pad,pad+x.length);
    }
    function crc(data,start,end) {
        let v=0;
        for(let i=start;i<end;i++){v^=data[i]<<8;for(let j=0;j<8;j++)v=((v<<1)^((v&0x8000)?0x1021:0))&0xffff;}
        return v;
    }
    function parseBlock(raw) {
        const zero=raw.slice(1,12).indexOf(0)+1;
        if(raw[0]!==42 || zero<=1) fail('Missing or invalid cassette filename.');
        const nameBytes=raw.slice(1,zero);if(nameBytes.some(b=>b>127))fail('Non-ASCII cassette filename.');
        const name=String.fromCharCode(...nameBytes), p=zero+1, h=p+17;
        if(raw.length<h+2)fail(name+': truncated header.');
        const u16=i=>raw[i]+256*raw[i+1], u32=i=>(raw[i]+256*raw[i+1]+65536*raw[i+2]+16777216*raw[i+3]);
        const number=u16(p+8), length=u16(p+10), start=h+2,end=start+length;
        if(crc(raw,1,h)!==raw[h]*256+raw[h+1])fail(`${name}: block ${number}: header CRC mismatch.`);
        if(length<1||length>256||raw.length<end+2)fail(`${name}: block ${number}: invalid size or truncated data.`);
        if(crc(raw,start,end)!==raw[end]*256+raw[end+1])fail(`${name}: block ${number}: data CRC mismatch.`);
        return {name,number,load:u32(p),execute:u32(p+4),flags:raw[p+12],payload_offset:start,payload_length:length,header_crc_valid:true,data_crc_valid:true};
    }
    function decodeBlocks(x,rate) {
        const filtered=bandpass(x,rate), crossings=[];
        let peak=1;
        for(let i=0;i<x.length;i++){peak=Math.max(peak,Math.abs(x[i]));if(i+1<x.length&&(filtered[i]>0)!==(filtered[i+1]>0))crossings.push(i+1);}
        const k=new Int8Array(Math.max(0,crossings.length-1));
        for(let i=0;i<k.length;i++){const d=(crossings[i+1]-crossings[i])*44100/rate;k[i]=d<5?-1:d<14?1:d<25?0:-1;}
        function readByte(j){
            const f=[];let value=0;
            for(let i=0;i<10;i++){
                if(j>=k.length)return null;const b=k[j],n=b===1?4:2;
                if(b<0||j+n>k.length||(i===0&&b!==0)||(i===9&&b!==1))return null;
                for(let a=0;a<n;a++)if(k[j+a]!==b)return null;
                f.push(crossings[j]);if(i>=1&&i<=8)value|=b<<(i-1);j+=n;
            }f.push(crossings[j]);return {value,j,f};
        }
        const blocks=[];let offset=0;
        function excerpt(frames,first,last){const start=frames[first][0],end=frames[last][10],samples=[];for(let i=start;i<=end;i++)samples.push(Math.round(x[i]/peak*1000));return {start_sample:start,samples};}
        for(let i=100;i<k.length;i++){
            if(k[i]!==0||k[i-1]!==1)continue;
            let carrier=true;for(let a=i-100;a<i;a++)if(k[a]!==1){carrier=false;break;}
            if(!carrier)continue;
            const raw=[],frames=[];let j=i;
            while(j<k.length){const r=readByte(j);if(!r)break;raw.push(r.value);frames.push(r.f);j=r.j;const start=j;while(j<k.length&&k[j]===1&&j-start<60)j++;if(j-start>=60)break;}
            if(raw[0]!==42)continue;
            const b=parseBlock(raw);b.raw_bytes=raw;b.frame_boundaries=frames;b.program_offset=offset;
            b.waveform=excerpt(frames,0,Math.min(7,frames.length-1));
            b.payload_waveform=excerpt(frames,b.payload_offset,b.payload_offset+Math.min(8,b.payload_length)-1);
            offset+=b.payload_length;blocks.push(b);
        }
        if(!blocks.length)fail('No valid Acorn cassette blocks found.');
        const first=blocks[0], program=[];
        blocks.forEach((b,i)=>{
            if(b.name!==first.name||b.load!==first.load||b.execute!==first.execute)fail('Multiple files or inconsistent cassette headers; split the recording first.');
            if(b.number!==i)fail(`Expected block ${i}, found block ${b.number}.`);
            if(Boolean(b.flags&128)!==(i===blocks.length-1))fail('Missing or unexpected final block flag.');
            program.push(...b.raw_bytes.slice(b.payload_offset,b.payload_offset+b.payload_length));
        });return {blocks,program};
    }
    function detokenise(program){
        let i=0,previous=-1;const lines=[];
        for(;;){
            if(i+2===program.length&&program[i]===13&&program[i+1]===255)break;
            if(i+4>program.length||program[i]!==13)fail('Invalid BBC BASIC line header or missing end marker.');
            const number=program[i+1]*256+program[i+2],length=program[i+3];
            if(number<=previous||number>32767||length<4||i+length>program.length)fail('Invalid BBC BASIC line number or length.');
            previous=number;let body='',quoted=false,literal=null;const segments=[];
            for(let j=i+4;j<i+length;){
                const start=j,a=program[j++];let text,kind='character';
                if(a===34)quoted=!quoted;if(a===58&&literal==='DATA'&&!quoted)literal=null;
                if(a>=128&&!quoted&&literal===null){
                    if(a===0x8d){if(j+3>i+length)fail('Truncated encoded line reference.');const t=program[j]^0x54,lo=(program[j+1]&63)|((t&48)<<2),hi=(program[j+2]&63)|((t&12)<<4);j+=3;text=String(hi*256+lo);kind='line_reference';}
                    else {text=TOKENS[a-128];kind='token';if(text==='REM'||text==='DATA')literal=text;}
                }else text=String.fromCharCode(a);
                segments.push({offset:start,length:j-start,kind,text});body+=text;
            }
            lines.push({number,offset:i,length,source:String(number)+(body.startsWith(' ')?'':' ')+body,segments});i+=length;
        }return {bytes:program,lines,listing:lines.map(l=>l.source+'\n').join('')};
    }
    function decode(buffer,filename){const {x,rate}=readWav(buffer),{blocks,program}=decodeBlocks(x,rate);return {schema_version:1,decoder_version:'browser-0.2.0',recording:{filename,sample_rate:rate,sample_count:x.length,waveform_scale:1000},blocks,program:detokenise(program)};}
    const api=Object.freeze({decode,MAX_FILE});
    if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.AcornWavDecoder=api;
})(typeof window==='undefined'?globalThis:window);
