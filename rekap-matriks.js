
/* MARSELA - Rekap matriks bulanan */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const today = () => new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Jakarta',
    year:'numeric',
    month:'2-digit',
    day:'2-digit'
}).format(new Date());

const monthName = m => new Date(m+'-01T12:00:00Z').toLocaleDateString('id-ID',{
    month:'long',year:'numeric',timeZone:'UTC'
});

const dateName = d => new Date(d+'T12:00:00Z').toLocaleDateString('id-ID',{
    day:'numeric',month:'short',year:'numeric',timeZone:'UTC'
});

const rules = {
    'Caberawit':['PAUD','SD / Caberawit'],
    'Muda-Mudi':['Muda - Mudi'],
    'Kelompok':['Bapak - Bapak','Ibu - Ibu','Duda','Janda'],
    'Desa':['Bapak - Bapak','Ibu - Ibu','Duda','Janda'],
    'Pusat':['Bapak - Bapak','Ibu - Ibu','Duda','Janda','Muda - Mudi','SMP Sederajat','SMA Sederajat']
};

const tones = {
    Hadir:'hadir', Izin:'izin', Sakit:'sakit',
    Alpa:'alpa', Belum:'belum','—':'na'
};

const pct = (h,n) => n
    ? (100*h/n).toFixed(1).replace('.',',')+'%'
    : '—';

const admin = () => !!window.marselaIsAdmin?.();

let db, model=null, revision=0, finishPrint=null;

function monday(d){
    const day=new Date(d+'T12:00:00Z');
    day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7));
    return day.toISOString().slice(0,10);
}

function groups(events){
    const list=[];
    for(const e of events){
        const key=monday(e.event_date);
        const last=list[list.length-1];
        if(last?.key===key) last.count++;
        else list.push({key,count:1});
    }
    return list;
}

function eligible(m,e){
    return m.is_active!==false &&
    ((rules[e.jenis_pengajian]||[]).includes(m.kategori) ||
    (['Kelompok','Desa'].includes(e.jenis_pengajian) &&
    e.include_mudamudi && m.kategori==='Muda - Mudi'));
}

function status(m,e,attendance,assumeAlpa,now){
    const key=String(e.id)+'|'+String(m.id);

    if(attendance.has(key)){
        const s=attendance.get(key);
        return ['Hadir','Izin','Sakit','Alpa'].includes(s)
            ? s : 'Belum';
    }

    if(!eligible(m,e)) return '—';

    return assumeAlpa && e.event_date<now && !e.is_open
        ? 'Alpa' : 'Belum';
}

function matrix(members,events,attendance,assumeAlpa,now){
    const entries=members.map(m=>({
        member:m,
        cells:events.map(e=>status(m,e,attendance,assumeAlpa,now))
    })).filter(r=>r.cells.some(s=>s!=='—'));

    const totals=events.map((e,i)=>{
        const s=entries.map(r=>r.cells[i]);
        return {
            h:s.filter(x=>x==='Hadir').length,
            n:s.filter(x=>x!=='—').length
        };
    });

    return {entries,totals};
}

function table(events,data,weekNumbers){
    const head=groups(events).map(g=>`
        <th colspan="${g.count}" scope="colgroup">
            Minggu ${weekNumbers.get(g.key)}
        </th>
    `).join('');

    const columns=events.map(e=>`
        <th scope="col">
            <strong>${esc(dateName(e.event_date))}</strong>
            <small>${esc(e.title)}</small>
        </th>
    `).join('');

    const rows=data.entries.map((r,i)=>{
        const n=r.cells.filter(s=>s!=='—').length;
        const h=r.cells.filter(s=>s==='Hadir').length;

        return `
        <tr>
            <td>${i+1}</td>
            <th scope="row">${esc(r.member.nama)}</th>
            ${r.cells.map(s=>`
                <td>
                    <span class="mx-pill mx-${tones[s]}">${esc(s)}</span>
                </td>
            `).join('')}
            <td>${h}/${n} · ${pct(h,n)}</td>
        </tr>`;
    }).join('');

    const h=data.totals.reduce((n,x)=>n+x.h,0);
    const n=data.totals.reduce((n,x)=>n+x.n,0);

    return `
    <table class="mx-table" style="--mx-event-count:${events.length}">
    <colgroup>
        <col class="mx-col-no">
        <col class="mx-col-name">
        ${events.map(()=>'<col class="mx-col-event">').join('')}
        <col class="mx-col-total">
    </colgroup>
        <thead>
            <tr>
                <th rowspan="2">No.</th>
                <th rowspan="2">Nama lengkap</th>
                ${head}
                <th rowspan="2">Hadir / Total</th>
            </tr>
            <tr>${columns}</tr>
        </thead>
        <tbody>
            ${rows||`<tr><td colspan="${events.length+3}">Tidak ada anggota yang sesuai.</td></tr>`}
        </tbody>
        <tfoot>
            <tr>
                <th colspan="2">Persentase kehadiran</th>
                ${data.totals.map(x=>`<td>${pct(x.h,x.n)}</td>`).join('')}
                <td>${pct(h,n)}</td>
            </tr>
        </tfoot>
    </table>`;
}

async function allRows(name,fields,modify){
    const out=[];
    for(let from=0;;from+=1000){
        const r=await modify(
            db.from(name).select(fields)
        ).range(from,from+999);

        if(r.error) throw r.error;

        out.push(...(r.data||[]));

        if(!r.data||r.data.length<1000) return out;
    }
}

async function load(){
    if(!admin()) return;

    const ticket=++revision;
    const month=$('mx-month').value;
    const type=$('mx-type').value;
    const now=today();

    model=null;
    $('mx-result').innerHTML='';
    $('mx-pick').hidden=true;
    $('mx-print').disabled=true;
    $('mx-alpa').checked=false;

    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
        month>now.slice(0,7)){
        $('mx-info').textContent='Pilih bulan yang valid.';
        return;
    }

    const [y,m]=month.split('-').map(Number);
    const last=String(
        new Date(Date.UTC(y,m,0)).getUTCDate()
    ).padStart(2,'0');

    const end=[month+'-'+last,now].sort()[0];

    $('mx-info').textContent='Memuat data rekap...';
    $('mx-load').disabled=true;

    try{
        if(!db){
            const c=window.MARSeLA_CONFIG;
            if(!c?.supabaseUrl||!c.supabaseAnonKey||!window.supabase)
                throw Error('Supabase belum terhubung.');

            db=window.supabase.createClient(
                c.supabaseUrl,c.supabaseAnonKey,{
                    auth:{
                        persistSession:false,
                        autoRefreshToken:false,
                        detectSessionInUrl:false
                    }
                }
            );
        }

        const [members,events]=await Promise.all([
            allRows(
                'marsela_members',
                'id,nama,kategori,is_active',
                q=>q.order('id')
            ),
            allRows(
                'marsela_events',
                'id,title,event_date,jenis_pengajian,include_mudamudi,is_open,is_archived',
                q=>{
                    q=q.gte('event_date',month+'-01')
                        .lte('event_date',end)
                        .eq('is_archived',false);

                    if(type) q=q.eq('jenis_pengajian',type);
                    return q.order('event_date').order('id');
                }
            )
        ]);

        const attendance=new Map();

        for(let i=0;i<events.length;i+=50){
            const list=await allRows(
                'marsela_attendance',
                'event_id,member_id,status',
                q=>q.in(
                    'event_id',
                    events.slice(i,i+50).map(e=>e.id)
                ).order('event_id').order('member_id')
            );

            for(const a of list){
                attendance.set(
                    String(a.event_id)+'|'+String(a.member_id),
                    a.status
                );
            }

            if(ticket!==revision||!admin()) return;
        }

        if(ticket!==revision||!admin()) return;

        const known=new Set(members.map(m=>String(m.id)));

        for(const key of attendance.keys()){
            const id=key.split('|')[1];
            if(!known.has(id)){
                members.push({
                    id,nama:'Anggota #'+id,
                    kategori:'',is_active:false
                });
                known.add(id);
            }
        }

        members.sort((a,b)=>
            a.nama.localeCompare(b.nama,'id')||
            String(a.id).localeCompare(String(b.id))
        );

        model={members,events,attendance,month,type,now};

        $('mx-choices').innerHTML=events.map(e=>`
            <label>
                <input type="checkbox" data-mx-id="${esc(e.id)}" checked>
                ${esc(dateName(e.event_date))} · ${esc(e.title)}
            </label>
        `).join('');

        $('mx-pick').hidden=!events.length;

        render();

    }catch(err){
        if(ticket===revision&&admin()){
            $('mx-info').textContent=
                'Gagal memuat rekap: '+(err.message||String(err));
        }
    }finally{
        if(ticket===revision) $('mx-load').disabled=false;
    }
}

function current(){
    if(!model||!admin()) return null;

    const checked=new Set(
        [...$('mx-choices').querySelectorAll('input:checked')]
            .map(x=>x.dataset.mxId)
    );

    const events=model.events.filter(
        e=>checked.has(String(e.id))
    );

    const weekNumbers=new Map(
        groups(model.events).map((g,i)=>[g.key,i+1])
    );

    return {
        ...model,
        events,
        weekNumbers,
        assumeAlpa:$('mx-alpa').checked
    };
}

function render(){
    const v=current();
    if(!v) return;

    $('mx-print').disabled=!v.events.length;

    $('mx-info').textContent=v.events.length
        ? `${v.events.length} dari ${model.events.length} kegiatan · ${monthName(v.month)}`
        : 'Tidak ada kegiatan yang dipilih pada bulan ini.';

    $('mx-result').innerHTML=v.events.length
        ? table(
            v.events,
            matrix(v.members,v.events,v.attendance,v.assumeAlpa,v.now),
            v.weekNumbers
        )
        : '';
}

function printMatrix(){
    const v=current();
    if(!v||!v.events.length) return;

    if(finishPrint) finishPrint();

    const sheet=document.createElement('section');
    sheet.id='mx-print-sheet';

    const title='Rekap Presensi Marsela — '+monthName(v.month)+
        (v.type?' — '+v.type:'');

    const parts=[];
    const full=matrix(
        v.members,v.events,v.attendance,v.assumeAlpa,v.now
    );

    for(let i=0;i<v.events.length;i+=8){
        const events=v.events.slice(i,i+8);

        const data={
            entries:full.entries.map(r=>({
                member:r.member,
                cells:r.cells.slice(i,i+8)
            })),
            totals:full.totals.slice(i,i+8)
        };

        parts.push(`
            <section class="mx-page">
                <h1>Rekap Kehadiran Pengajian Marsela</h1>
                <h2>
                    ${esc(monthName(v.month))} ·
                    ${esc(v.type||'Semua jenis')} ·
                    Bagian ${i/8+1}/${Math.ceil(v.events.length/8)}
                </h2>

                ${table(events,data,v.weekNumbers)}

                <p>
                    —: tidak termasuk peserta.
                    Belum: belum tercatat.
                    ${v.assumeAlpa?'Alpa: belum tercatat pada kegiatan lampau yang ditutup berdasarkan konfirmasi pengurus. ':''}
                    Peserta historis berdasarkan kategori aktif
                    saat ini dan riwayat yang tercatat.
                    Persentase dihitung per bagian.
                </p>
            </section>
        `);
    }

    sheet.innerHTML=parts.join('');

    const oldTitle=document.title;
    const pageStyle=document.createElement('style');

    pageStyle.textContent=
        '@media print{@page{size:A4 landscape;margin:10mm}}';

    document.head.appendChild(pageStyle);

    const cleanup=()=>{
        document.documentElement.classList.remove('mx-printing');
        document.title=oldTitle;
        sheet.remove();
        pageStyle.remove();
        window.removeEventListener('afterprint',cleanup);
        finishPrint=null;
    };

    finishPrint=cleanup;

    document.body.appendChild(sheet);
    document.title=title;
    document.documentElement.classList.add('mx-printing');

    window.addEventListener('afterprint',cleanup,{once:true});

    try{
        window.print();
    }catch(e){
        cleanup();
        alert('Dialog cetak tidak tersedia.');
    }
}

function invalidate(){
    revision++;
    model=null;
    $('mx-result').innerHTML='';
    $('mx-choices').innerHTML='';
    $('mx-pick').hidden=true;
    $('mx-print').disabled=true;
    $('mx-load').disabled=false;
    $('mx-alpa').checked=false;
    $('mx-info').textContent=
        'Klik Tampilkan Rekap untuk memuat periode yang dipilih.';
}

function mount(){
    const host=$('rekap-section');
    if(!host||$('mx-panel')) return;

    const panel=document.createElement('article');

    panel.id='mx-panel';
    panel.className='insight-panel';
    panel.hidden=true;

    panel.innerHTML=`
        <h3>Rekap Presensi Bulanan</h3>
        <p>Nama anggota per baris dan tanggal kegiatan per kolom.</p>

        <div class="mx-tools">
            <label>
                Bulan kegiatan
                <input id="mx-month" type="month">
            </label>

            <label>
                Jenis pengajian
                <select id="mx-type">
                    <option value="">Semua jenis</option>
                    ${Object.keys(rules).map(k=>`
                        <option value="${esc(k)}">${esc(k)}</option>
                    `).join('')}
                </select>
            </label>

            <button type="button" id="mx-load">Tampilkan Rekap</button>
            <button type="button" id="mx-print" disabled>Cetak / Simpan PDF</button>
        </div>

        <details id="mx-pick" hidden>
            <summary>Pilih kegiatan yang ditampilkan</summary>
            <div id="mx-choices"></div>
        </details>

        <label class="mx-confirm">
            <input type="checkbox" id="mx-alpa">
            Data presensi lampau telah lengkap:
            tampilkan yang belum tercatat sebagai Alpa.
        </label>

        <div class="mx-legend">
            ${['Hadir','Izin','Sakit','Alpa','Belum','—'].map(s=>`
                <span class="mx-pill mx-${tones[s]}">${esc(s)}</span>
            `).join('')}
        </div>

        <p id="mx-info" role="status">
            Pilih bulan, lalu klik Tampilkan Rekap.
        </p>

        <div id="mx-result" class="mx-scroll"></div>

        <p class="mx-note">
            Peserta historis mengikuti kategori anggota aktif saat ini
            dan catatan presensi yang tersimpan.
            Tanda — berarti tidak termasuk peserta kegiatan.
            Alpa hanya tampilan laporan, bukan perubahan database.
        </p>
    `;

    const old=host.querySelector('.subcard');

    if(old) host.insertBefore(panel,old);
    else host.appendChild(panel);

    const style=document.createElement('style');

    style.textContent=`
        #mx-panel{
            margin:0 0 20px;
            min-width:0;
        }

        #mx-panel[hidden],
        #mx-pick[hidden],
        #mx-print-sheet{
            display:none!important;
        }

        #mx-panel h3{margin-bottom:8px}

        #mx-panel p{
            color:#536c7a;
            font-size:.87rem;
            margin:8px 0;
        }

        .mx-tools{
            display:flex;
            align-items:end;
            flex-wrap:wrap;
            gap:10px;
            margin:14px 0;
        }

        .mx-tools label{
            flex:1 1 150px;
            display:grid;
            gap:5px;
            font-size:.85rem;
            font-weight:700;
            min-width:0;
        }

        .mx-tools button{
            flex:1 1 140px;
            white-space:normal;
        }

        #mx-pick{
            margin:12px 0;
            border:1px solid #dbe6e9;
            border-radius:10px;
            padding:10px;
        }

        #mx-choices{
            display:grid;
            gap:6px;
            max-height:220px;
            overflow:auto;
            margin-top:8px;
        }

        #mx-choices label,.mx-confirm{
            display:flex;
            gap:8px;
            align-items:flex-start;
            font-size:.85rem;
            cursor:pointer;
        }

        #mx-choices input,.mx-confirm input{
            width:auto!important;
            flex:none;
        }

        .mx-confirm{margin:14px 0}

        .mx-legend{
            display:flex;
            flex-wrap:wrap;
            gap:6px;
            margin:12px 0;
        }

        .mx-scroll{
            overflow:auto;
            max-height:72vh;
            border:1px solid #dbe6e9;
            border-radius:10px;
        }

        .mx-table{
            width:100%;
            border-collapse:separate;
            border-spacing:0;
            font-size:12px;
        }

        .mx-table th,.mx-table td{
            position:static;
            letter-spacing:0;
            text-transform:none;
            border-right:1px solid #dbe6e9;
            border-bottom:1px solid #dbe6e9;
            padding:7px;
            text-align:center;
            white-space:normal;
            vertical-align:middle;
            color:#183449;
        }

        .mx-table thead th{
            background:#ffe091;
            color:#513b16;
            font-weight:800;
        }

        .mx-table thead small{
            display:block;
            font-size:10px;
            font-weight:normal;
            margin-top:4px;
        }

        .mx-table tbody th{
            min-width:170px;
            text-align:left;
            background:#fff;
            font-weight:600;
        }

        .mx-table tbody td{
            min-width:70px;
            background:#fff;
        }

        .mx-table tbody td:first-child{
            min-width:35px;
        }

        .mx-table tfoot th,.mx-table tfoot td{
            background:#e5f4ec;
            font-weight:700;
        }

        .mx-pill{
            display:inline-block;
            border-radius:99px;
            padding:3px 7px;
            min-width:48px;
            text-align:center;
            font-size:11px;
            font-weight:700;
            white-space:nowrap;
        }

        .mx-hadir{background:#15735a;color:#fff}
        .mx-izin{background:#ffe49a;color:#62450a}
        .mx-sakit{background:#dbeafe;color:#174a86}
        .mx-alpa{background:#b91c1c;color:#fff}
        .mx-belum{background:#e6e8eb;color:#4b5563}
        .mx-na{background:#f4f4f4;color:#777}

        #mx-panel .mx-note{font-size:12px}

        @media print{

            html.mx-printing,
            html.mx-printing body{
                display:block!important;
                position:static!important;
                background:white!important;
                margin:0!important;
                padding:0!important;
                width:auto!important;
                max-width:none!important;
                min-width:0!important;
                height:auto!important;
                min-height:0!important;
                overflow:visible!important;
            }

            html.mx-printing body>
            :not(#mx-print-sheet){
                display:none!important;
            }

            html.mx-printing #mx-print-sheet{
                display:block!important;
                color:#183449;
                font:10pt Arial,sans-serif;
                print-color-adjust:exact;
                -webkit-print-color-adjust:exact;
            }

            #mx-print-sheet .mx-page+.mx-page{
                break-before:page;
                page-break-before:always;
            }

            #mx-print-sheet h1,
            #mx-print-sheet h2{
                text-align:center;
                color:#183449;
                margin:0 0 6pt;
                font:bold 13pt Arial,sans-serif;
            }

            #mx-print-sheet h2{
                font-size:10pt;
                margin-bottom:10pt;
            }

            #mx-print-sheet .mx-table{
                width:100%;
                border-collapse:collapse;
                table-layout:auto;
                overflow:visible;
                border-radius:0;
                box-shadow:none;
            }

            #mx-print-sheet thead{
                display:table-header-group;
            }

            #mx-print-sheet tbody,
            #mx-print-sheet tfoot{
                display:table-row-group;
            }

            #mx-print-sheet tr{
                display:table-row;
                break-inside:avoid;
                page-break-inside:avoid;
            }

            #mx-print-sheet th,
            #mx-print-sheet td{
                display:table-cell;
                position:static;
                min-width:0!important;
                padding:3pt;
                border:1px solid #84929b;
                font-size:8pt;
                overflow-wrap:anywhere;
            }

            #mx-print-sheet .mx-pill{
                font-size:7.5pt;
                min-width:0;
                padding:2pt 3pt;
            }

            #mx-print-sheet .mx-table thead small{
                font-size:7pt;
            }

            #mx-print-sheet .mx-page p{
                font-size:8pt;
                margin:7pt 0 0;
            }
        }
    `;

    document.head.appendChild(style);

    $('mx-month').value=today().slice(0,7);
    $('mx-month').max=$('mx-month').value;
    $('mx-type').value='Muda-Mudi';

    $('mx-load').addEventListener('click',load);
    $('mx-print').addEventListener('click',printMatrix);
    $('mx-alpa').addEventListener('change',render);
    $('mx-choices').addEventListener('change',render);
    $('mx-month').addEventListener('change',invalidate);
    $('mx-type').addEventListener('change',invalidate);

    const sync=()=>{
        panel.hidden=!admin();

        if(panel.hidden){
            invalidate();
            if(finishPrint) finishPrint();
        }
    };

    const menu=$('marsela-admin-menu-items');

    if(menu){
        new MutationObserver(sync).observe(menu,{
            attributes:true,
            attributeFilter:['hidden']
        });
    }

    window.addEventListener('marsela:events-changed',()=>{
        if(model) invalidate();
    });

    sync();
}

document.addEventListener('DOMContentLoaded',mount);

})();
