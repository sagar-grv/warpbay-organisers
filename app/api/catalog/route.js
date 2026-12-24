import * as XLSX from "xlsx";
import {queue} from "../../../lib/screen-storage.js";
import {buildCatalog,readCatalogObservations,catalogQuery,catalogPage,filterCatalog,catalogTable} from "../../../lib/lead-catalog.js";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const noStore={"cache-control":"private, no-store"};
export async function GET(req){
 try{
  const params=new URL(req.url).searchParams,q=catalogQuery(params);
  const leads=buildCatalog(await readCatalogObservations(await queue()));
  const format=params.get("export");
  if(!format)return Response.json(catalogPage(leads,q),{headers:noStore});
  if(!["csv","xlsx"].includes(format))return Response.json({error:"Unknown export format."},{status:400,headers:noStore});
  const {head,rows}=catalogTable(filterCatalog(leads,q));
  if(format==="xlsx"){
   if(rows.some(r=>r.some(v=>v.length>32767)))return Response.json({error:"A cell exceeds the Excel length limit; use CSV."},{status:422,headers:noStore});
   const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([head,...rows]);sheet["!autofilter"]={ref:sheet["!ref"]};
   XLSX.utils.book_append_sheet(book,sheet,"Unique companies");
   return new Response(XLSX.write(book,{type:"buffer",bookType:"xlsx",compression:true}),{headers:{...noStore,"content-type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","content-disposition":'attachment; filename="warpbay-lead-directory.xlsx"'}});
  }
  const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';
  return new Response("\uFEFF"+[head,...rows].map(r=>r.map(quote).join(",")).join("\r\n"),{headers:{...noStore,"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="warpbay-lead-directory.csv"'}});
 }catch(e){
  console.error("catalog",e.code||e.name);
  return Response.json({error:e instanceof RangeError?e.message:"Could not load the lead directory."},{status:e instanceof RangeError?413:500,headers:noStore});
 }
}
