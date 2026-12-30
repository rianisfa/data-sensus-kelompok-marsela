/* MARSELA Insights: tren, riwayat anggota, laporan cetak. Baca-saja. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const cfg=window.MARSeLA_CONFIG||{};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const today=()=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const f=k=>parts.find(p=>p.type===k).value;return `${f('year')}-${f('month')}-${f('day')}`;};
 const monthShift=(iso,n)=>{const [y,m]=iso.slice(0,7).split('-').map(Number);const d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7);};
 const friendlyDate=s=>new Date(s+'T12:00:00Z').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const monthText=s=>new Date(s+'-01T12:00:00Z').toLocaleDateString('id-ID',{month:'long',year:'numeric',timeZone:'UTC'});
 const rules={'Caberawit':['PAUD','SD / Caberawit'],'Muda-Mudi':['Muda - Mudi'],'Kelompok':['Bapak - Bapak','Ibu - Ibu','Duda','Janda'],'Desa':['Bapak - Bapak','Ibu - Ibu','Duda','Janda'],'Pusat':['Bapak - Bapak','Ibu - Ibu','Duda','Janda','Muda - Mudi','SMP Sederajat','SMA Sederajat']};
 let db, members=[], cache=new Map(), reportRows=[], reportMonth='', reportType='', requestCounter=0;
 const statusMsg=(id,s)=>{$(id).textContent=s;};
 async function allRows(table,fields,modify){const rows=[];for(let from=0;from<100000;from+=1000){let q=db.from(table).select(fields).range(from,from+999);if(modify)q=modify(q);const r=await q;if(r.error)throw r.error;rows.push(...(r.data||[]));if(!r.data||r.data.length<1000)break;}return rows;}
 async function initMembers(){members=await allRows('marsela_members','id,nama,kategori,is_active',q=>q.order('id',{ascending:true}));populateMembers();}
 const participants=e=>{const categories=[...(rules[e.jenis_pengajian]||[])];if(['Kelompok','Desa'].includes(e.jenis_pengajian)&&e.include_mudamudi)categories.push('Muda - Mudi');return members.filter(m=>m.is_active!==false&&categories.includes(m.kategori));};
 async function getEvents(from,to){return allRows('marsela_events','id,title,event_date,notes,jenis_pengajian,include_mudamudi',q=>q.gte('event_date',from).lte('event_date',to).order('event_date',{ascending:true}).order('id',{ascending:true}));}
 async function getAttendances(events){const ids=events.map(e=>e.id);if(!ids.length)return[];const result=[];for(let i=0;i<ids.length;i+=80){const subset=ids.slice(i,i+80);const rows=await allRows('marsela_attendance','event_id,member_id,status',q=>q.in('event_id',subset).order('event_id',{ascending:true}).order('member_id',{ascending:true}));result.push(...rows);}return result;}
 async function getPeriod(from,to){const key=from+'|'+to;if(cache.has(key))return cache.get(key);const events=await getEvents(from,to),attendance=await getAttendances(events);const byEvent=new Map();for(const a of attendance){const k=String(a.event_id);if(!byEvent.has(k))byEvent.set(k,new Map());byEvent.get(k).set(Number(a.member_id),a.status);}const result={events,byEvent};cache.set(key,result);return result;}
 function analyze(e,map){const allowed=participants(e),attended=map.get(String(e.id))||new Map();let hadir=0,izin=0,sakit=0;for(const m of allowed){const s=attended.get(Number(m.id));if(s==='Hadir')hadir++;else if(s==='Izin')izin++;else if(s==='Sakit')sakit++;}return{event:e,total:allowed.length,hadir,izin,sakit,belum:Math.max(0,allowed.length-hadir-izin-sakit)};}
 const percentage=(num,den)=>den?(num/den*100).toFixed(1).replace('.',',')+'%':'—';
 function populateMembers(){const selected=$('insight-member-select').value,search=$('insight-member-search').value.trim().toLocaleLowerCase('id-ID');const list=members.filter(m=>!search||m.nama.toLocaleLowerCase('id-ID').includes(search)).sort((a,b)=>a.nama.localeCompare(b.nama,'id'));$('insight-member-select').innerHTML='<option value="">— Pilih anggota —</option>'+list.map(m=>`<option value="${Number(m.id)}">${esc(m.nama)}${m.is_active===false?' (nonaktif)':''}</option>`).join('');if(list.some(m=>String(m.id)===selected))$('insight-member-select').value=selected;}
 async function trend(){const version=++requestCounter, months=Number($('insight-trend-months').value),now=today().slice(0,7),from=monthShift(now,1-months)+'-01',type=$('insight-trend-type').value;statusMsg('insight-trend-chart','Memuat tren bulanan…');try{const {events,byEvent}=await getPeriod(from,today());if(version!==requestCounter)return;const monthsList=Array.from({length:months},(_,i)=>monthShift(now,i-months+1));const data=monthsList.map(month=>{let total=0,hadir=0,count=0;events.filter(e=>e.event_date.startsWith(month)&&(!type||e.jenis_pengajian===type)).forEach(e=>{const x=analyze(e,byEvent);total+=x.total;hadir+=x.hadir;count++;});return{month,total,hadir,count};});const eligible=data.filter(x=>x.total>0);
 const last=eligible.at(-1),prev=eligible.at(-2);
 const delta=last&&prev?100*(last.hadir/last.total-prev.hadir/prev.total):null;
 const deltaText=delta===null?'Belum cukup data':`${delta>0?'+':''}${delta.toFixed(1).replace('.',',')} poin persentase`;
 const kinds=['Caberawit','Muda-Mudi','Kelompok','Desa','Pusat'];
 const perKind=kinds.map(kind=>{let total=0,hadir=0,count=0;for(const e of events){if(e.jenis_pengajian!==kind)continue;const a=analyze(e,byEvent);total+=a.total;hadir+=a.hadir;count++;}return {kind,total,hadir,count};});
 const compare=type?'':`<section class="premium-compare" aria-label="Perbandingan kehadiran per jenis pengajian"><h4>Perbandingan Jenis Pengajian</h4><p>Periode yang sama dengan grafik tren. Persentase dihitung dari total hadir dibagi total kesempatan hadir.</p><div class="premium-compare-grid">${perKind.map(x=>`<div class="premium-compare-card"><span>${esc(x.kind)}</span><strong>${percentage(x.hadir,x.total)}</strong><small>${x.count} kegiatan · ${x.hadir} dari ${x.total} kesempatan</small></div>`).join('')}</div></section>`;
 const headline=`<div class="premium-analytics-kpis"><div><span>Periode terakhir dengan data</span><strong>${last?esc(monthText(last.month)):'Belum ada data'}</strong><small>${last?percentage(last.hadir,last.total):'—'} kehadiran</small></div><div><span>Perubahan terhadap periode sebelumnya yang memiliki data</span><strong>${deltaText}</strong><small>${last&&prev?`${esc(monthText(prev.month))} → ${esc(monthText(last.month))}`:'Minimal dua bulan dengan data diperlukan'}</small></div></div>`;
 $('insight-trend-chart').innerHTML=headline+data.map(x=>{const pct=x.total?x.hadir/x.total*100:0;return `<div class="insight-chart-row"><div class="insight-chart-label"><strong>${esc(monthText(x.month))}</strong><b>${percentage(x.hadir,x.total)}</b></div><div class="insight-chart-track"><div style="width:${pct.toFixed(2)}%" class="insight-chart-fill"></div></div><small>${x.count} kegiatan · ${x.hadir} Hadir / ${x.total} kesempatan</small></div>`;}).join('')+compare;}catch(e){statusMsg('insight-trend-chart','Gagal memuat tren: '+e.message);}}
 async function history(){const id=Number($('insight-member-select').value);if(!id){statusMsg('insight-member-results','Pilih anggota untuk melihat riwayat.');return;}const member=members.find(m=>Number(m.id)===id);if(!member)return;const months=Number($('insight-member-months').value),start=monthShift(today().slice(0,7),1-months)+'-01';statusMsg('insight-member-results','Memuat riwayat anggota…');try{const {events,byEvent}=await getPeriod(start,today());const list=events.filter(e=>{const allowed=[...(rules[e.jenis_pengajian]||[])];if(['Kelompok','Desa'].includes(e.jenis_pengajian)&&e.include_mudamudi)allowed.push('Muda - Mudi');return allowed.includes(member.kategori)||(byEvent.get(String(e.id))||new Map()).has(id);}).map(e=>({event:e,status:(byEvent.get(String(e.id))||new Map()).get(id)||'Belum'}));const count=s=>list.filter(x=>x.status===s).length; $('insight-member-results').innerHTML=`<div class="insight-metrics"><span><b>${list.length}</b>Total kegiatan</span><span><b>${count('Hadir')}</b>Hadir</span><span><b>${count('Izin')}</b>Izin</span><span><b>${count('Sakit')}</b>Sakit</span><span><b>${percentage(count('Hadir'),list.length)}</b>Kehadiran</span></div><div class="insight-scroll"><table><thead><tr><th>Tanggal</th><th>Kegiatan</th><th>Status</th></tr></thead><tbody>${list.length?list.map(x=>`<tr><td>${esc(friendlyDate(x.event.event_date))}</td><td>${esc(x.event.title)}</td><td><strong>${esc(x.status)}</strong></td></tr>`).join(''):'<tr><td colspan="3">Belum ada kegiatan pada periode ini.</td></tr>'}</tbody></table></div>`;
 }catch(e){statusMsg('insight-member-results','Gagal memuat riwayat: '+e.message);}}
 async function report(){const month=$('insight-report-month').value,kind=$('insight-report-type').value;if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){statusMsg('insight-report-results','Pilih bulan laporan yang valid.');return;}const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();const end=[month+'-'+last,today()].sort()[0];if(month+'-01'>today()){statusMsg('insight-report-results','Bulan mendatang belum memiliki laporan kehadiran.');return;}const btn=$('insight-report-load');btn.disabled=true;statusMsg('insight-report-results','Menyiapkan laporan bulanan…');try{const {events,byEvent}=await getPeriod(month+'-01',end);reportRows=events.filter(e=>!kind||e.jenis_pengajian===kind).map(e=>analyze(e,byEvent));reportMonth=month;reportType=kind;const sum=f=>reportRows.reduce((n,x)=>n+x[f],0),total=sum('total'),hadir=sum('hadir');$('insight-report-results').innerHTML=`<h4>Laporan ${esc(monthText(month))}${kind?' · '+esc(kind):''}</h4><div class="insight-metrics"><span><b>${reportRows.length}</b>Kegiatan</span><span><b>${total}</b>Kesempatan</span><span><b>${hadir}</b>Hadir</span><span><b>${sum('izin')}</b>Izin</span><span><b>${sum('sakit')}</b>Sakit</span><span><b>${percentage(hadir,total)}</b>Kehadiran</span></div><div class="insight-scroll"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>Kegiatan</th><th>Total</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>%</th></tr></thead><tbody>${reportRows.length?reportRows.map(x=>`<tr><td>${esc(friendlyDate(x.event.event_date))}</td><td>${esc(x.event.jenis_pengajian)}</td><td>${esc(x.event.title)}</td><td>${x.total}</td><td>${x.hadir}</td><td>${x.izin}</td><td>${x.sakit}</td><td>${percentage(x.hadir,x.total)}</td></tr>`).join(''):'<tr><td colspan="8">Belum ada kegiatan pada periode ini.</td></tr>'}</tbody></table></div>`;$('insight-report-print').disabled=!reportRows.length;
 }catch(e){reportRows=[];$('insight-report-print').disabled=true;statusMsg('insight-report-results','Gagal memuat laporan: '+e.message);}finally{btn.disabled=false;}}
 let finishPrint = null;

 function printReport() {
    if (!reportRows.length) return;

    if (
        $('insight-report-load').disabled ||
        $('insight-report-month').value !== reportMonth ||
        $('insight-report-type').value !== reportType
    ) {
        alert('Klik Tampilkan Laporan terlebih dahulu.');
        return;
    }

    if (finishPrint) finishPrint();

    const sum = f => reportRows.reduce((n, x) => n + x[f], 0);
    const total = sum('total');
    const hadir = sum('hadir');

    const title = 'Laporan Pengajian Marsela - ' +
        monthText(reportMonth) +
        (reportType ? ' - ' + reportType : '');

    const rows = reportRows.map((x, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${esc(friendlyDate(x.event.event_date))}</td>
            <td>${esc(x.event.jenis_pengajian)}</td>
            <td>${esc(x.event.title)}</td>
            <td>${x.total}</td>
            <td>${x.hadir}</td>
            <td>${x.izin}</td>
            <td>${x.sakit}</td>
            <td>${percentage(x.hadir, x.total)}</td>
        </tr>
    `).join('');

    const sheet = document.createElement('section');
    sheet.id = 'marsela-print-report';

    sheet.innerHTML = `
        <h1>MARSELA DASHBOARD</h1>
        <h2>${esc(title)}</h2>
        <p>Dicetak: ${esc(friendlyDate(today()))} (WIB)</p>

        <div class="print-summary">
            <div><b>${reportRows.length}</b>Kegiatan</div>
            <div><b>${total}</b>Kesempatan</div>
            <div><b>${hadir}</b>Hadir</div>
            <div><b>${sum('izin')}</b>Izin</div>
            <div><b>${sum('sakit')}</b>Sakit</div>
            <div><b>${percentage(hadir, total)}</b>Kehadiran</div>
        </div>

        <table>
            <thead>
                <tr>
                    <th>No.</th>
                    <th>Tanggal</th>
                    <th>Jenis</th>
                    <th>Kegiatan</th>
                    <th>Total</th>
                    <th>Hadir</th>
                    <th>Izin</th>
                    <th>Sakit</th>
                    <th>Kehadiran</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>

        <p class="print-note">
            Persentase = Hadir / total kesempatan hadir.
            Total peserta historis dihitung berdasarkan
            kategori anggota aktif saat ini,
            bukan snapshot pertemuan.
        </p>
    `;

    const style = document.createElement('style');

    style.textContent = `
        #marsela-print-report {
            display: none !important;
        }

        @media print {
            @page {
                size: A4 landscape;
                margin: 14mm;
            }

            html.marsela-printing,
            html.marsela-printing body {
                display: block !important;
                position: static !important;
                margin: 0 !important;
                padding: 0 !important;
                width: auto !important;
                height: auto !important;
                min-height: 0 !important;
                min-width: 0 !important;
                max-width: none !important;
                overflow: visible !important;
                background: white !important;
            }

            html.marsela-printing body >
            :not(#marsela-print-report) {
                display: none !important;
            }

            html.marsela-printing #marsela-print-report {
                display: block !important;
                position: static;
                width: 100%;
                background: white;
                color: #183449;
                font: 11pt Arial, sans-serif;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
            }

            #marsela-print-report h1 {
                font: bold 20pt Arial, sans-serif;
                margin: 0 0 5pt;
                color: #17394c;
            }

            #marsela-print-report h2 {
                font: bold 14pt Arial, sans-serif;
                text-align: left;
                margin: 0 0 8pt;
                color: #17394c;
            }

            #marsela-print-report .print-summary {
                display: grid;
                grid-template-columns: repeat(6, minmax(0, 1fr));
                margin: 12pt 0;
                border: 1px solid #cbd5e1;
                break-inside: avoid;
            }

            #marsela-print-report .print-summary div {
                padding: 9pt 4pt;
                text-align: center;
                background: #e7f8f3;
                border: 1px solid #cbd5e1;
                font-size: 9pt;
            }

            #marsela-print-report .print-summary b {
                display: block;
                font-size: 16pt;
                margin-bottom: 4pt;
            }

            #marsela-print-report table {
                width: 100% !important;
                min-width: 0 !important;
                border-collapse: collapse;
                border-spacing: 0;
                table-layout: auto;
                border-radius: 0;
                box-shadow: none;
                overflow: visible;
            }

            #marsela-print-report thead {
                display: table-header-group;
            }

            #marsela-print-report tbody {
                display: table-row-group;
            }

            #marsela-print-report tr {
                display: table-row;
                break-inside: avoid;
                page-break-inside: avoid;
            }

            #marsela-print-report th,
            #marsela-print-report td {
                display: table-cell;
                position: static;
                border: 1px solid #cbd5e1;
                padding: 7pt 5pt;
                font: 9pt Arial, sans-serif;
                white-space: normal;
                overflow-wrap: anywhere;
                text-align: left;
            }

            #marsela-print-report th {
                background: #17394c;
                color: white;
                font-weight: bold;
            }

            #marsela-print-report td {
                color: #183449;
                background: white;
            }

            #marsela-print-report tr:nth-child(even) td {
                background: #f4f8f8;
            }

            #marsela-print-report .print-note {
                font-size: 9pt;
                margin-top: 12pt;
                break-inside: avoid;
            }
        }
    `;

    const originalTitle = document.title;

    const cleanup = () => {
        document.documentElement.classList.remove('marsela-printing');
        document.title = originalTitle;
        sheet.remove();
        style.remove();
        window.removeEventListener('afterprint', cleanup);
        finishPrint = null;
    };

    finishPrint = cleanup;

    document.head.appendChild(style);
    document.body.appendChild(sheet);
    document.documentElement.classList.add('marsela-printing');
    document.title = title;

    window.addEventListener('afterprint', cleanup, { once: true });

    try {
        window.print();
    } catch (error) {
        cleanup();
        console.error(error);
        alert('Dialog cetak tidak tersedia. Coba gunakan browser biasa.');
    }
 }

 document.addEventListener('DOMContentLoaded',async()=>{
  $('insight-report-month').value=today().slice(0,7);
  $('insight-trend-refresh').addEventListener('click',trend);$('insight-trend-type').addEventListener('change',trend);$('insight-trend-months').addEventListener('change',trend);
  $('insight-member-search').addEventListener('input',populateMembers);$('insight-member-select').addEventListener('change',history);$('insight-member-months').addEventListener('change',history);
  $('insight-report-load').addEventListener('click',report);$('insight-report-print').addEventListener('click',printReport);
  const valid=/^https:\/\/.+\.supabase\.co$/.test(cfg.supabaseUrl||'')&&cfg.supabaseAnonKey&&window.supabase;
  if(!valid){statusMsg('insight-trend-chart','Supabase belum terhubung. Periksa config.js.');return;}
  db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  try{await initMembers();await Promise.all([trend(),report()]);}catch(e){statusMsg('insight-trend-chart','Gagal memuat data: '+e.message);}
 });
})();
