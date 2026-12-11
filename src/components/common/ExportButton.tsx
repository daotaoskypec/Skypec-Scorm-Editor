import React,{useState} from 'react';
import {Download} from 'lucide-react';
import {useStudioStore} from '../../store/useStudioStore.ts';
export function ExportButton({projectId,label,className}:{projectId:string;label:string;className:string}){
 const [busy,setBusy]=useState(false);const setNotice=useStudioStore(s=>s.setNotice);
 async function run(){if(busy)return;setBusy(true);try{
 const r=await fetch(`/api/projects/${encodeURIComponent(projectId)}/export-zip`);
 if(!r.ok){const d=await r.json().catch(()=>null);throw new Error(d?.error||`HTTP ${r.status}`);}
 if(!r.headers.get('content-type')?.includes('application/zip'))throw new Error('Máy chủ không trả về ZIP');
 const blob=await r.blob();const sig=new Uint8Array(await blob.slice(0,4).arrayBuffer());if(sig[0]!==80||sig[1]!==75||sig[2]!==3||sig[3]!==4)throw new Error('Dữ liệu ZIP không hợp lệ');
 const header=r.headers.get('content-disposition')||'';const encoded=header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];let name='SCORM.zip';if(encoded)try{name=decodeURIComponent(encoded);}catch{};
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);setNotice({type:'success',text:'Đã tạo ZIP. Hãy kiểm thử import trên LMS.'});
 }catch(e){setNotice({type:'error',text:`Xuất SCORM thất bại: ${(e as Error).message}`});}finally{setBusy(false);}}
 return <button type="button" disabled={busy} onClick={run} className={className}><Download className="w-4 h-4"/><span>{busy?'Đang đóng gói…':label}</span></button>;
}
