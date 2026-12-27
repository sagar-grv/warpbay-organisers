// Same fixed synthetic fixtures from the v0.1.10 offline experiment.
export const url=id=>`https://fixture-${id}.test/`;
const doc=(title,body)=>`<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const schema=(id)=>JSON.stringify([{'@type':'Organization',name:'Northstar Events',url:url(id),email:'hello@fixture-'+id+'.test',telephone:'+91 22 4100 2345',address:{addressLocality:'Mumbai',addressCountry:'India'}},{'@type':'BusinessEvent',name:'Manufacturing Summit',startDate:'2027-06-11',endDate:'2027-06-12',organizer:{'@type':'Organization',name:'Northstar Events',url:url(id)},location:{name:'Convention Hall',address:{addressLocality:'Pune',addressCountry:'India'}}}]);
const markup=id=>'<main><h1>Northstar Events</h1><p>We organise international trade shows and conferences. Our annual events bring industry leaders, manufacturers and buyers together for B2B networking and professional development.</p><p>Manufacturing Summit, 11 June 2027, Convention Hall, Pune, India.</p><button>Register Now</button><footer>Business email: hello@fixture-'+id+'.test</footer></main><script type="application/ld+json">'+schema(id)+'</script>';
const expected=id=>({company:'Northstar Events',email:'hello@fixture-'+id+'.test',phone:'+91 22 4100 2345',city:'Mumbai',country:'India',event:'Manufacturing Summit',event_date:'2027-06-11',event_end:'2027-06-12',event_venue:'Convention Hall',event_city:'Pune',event_country:'India'});
// Encode script-end sequences because the JS deliberately creates JSON-LD in the live DOM.
const jsString=s=>JSON.stringify(s).replaceAll('<','\\u003c');
const renderScript=(id,when='sync')=>{
 const action=`document.getElementById('root').innerHTML=${jsString(markup(id))};`;
 return when==='promise'?`Promise.resolve().then(()=>{${action}})`:when==='timer'?`setTimeout(()=>{${action}},80)`:action;
};
const insert=(id,when='sync')=>doc('Northstar',`<div id="root">Loading…</div><script>${renderScript(id,when)}</script>`);
export const cases=[
 {id:'static',label:true,html:doc('Northstar',markup('static')),fields:expected('static')},
 ...['sync','promise','timer'].map(id=>({id,label:true,html:insert(id,id),fields:expected(id)})),
 {id:'provider',label:false,html:doc('Stand design services','<div id="root">Loading</div><script>document.getElementById("root").innerHTML="<p>We provide event software and event rentals.</p><p>We build client exhibition stands. Register Now for our software demo.</p>"</script>'),absent:['organiser','event','event_date']},
 {id:'directory',label:null,html:doc('Industry calendar','<div id="root">Loading</div><script>document.getElementById("root").innerHTML=\'<article><h2>External Manufacturing Summit</h2><time datetime="2027-06-11">June 11</time><a href="/other">Register Now</a><p>Organised by Other Business.</p></article>\'</script>'),absent:['organiser','event','event_date','email']},
 {id:'testimonial',label:null,html:doc('Supplier testimonials','<div id="root">Loading</div><script>document.getElementById("root").innerHTML=\'<section class="testimonials"><h2>Our clients say</h2><blockquote>We organise international conferences and trade shows. Register Now!</blockquote></section>\'</script>'),absent:['organiser','event','event_date','email']},
 {id:'malformed',label:false,html:'<title>Event rentals</title><body><p>We provide event software and event rentals.<div><script>syntax invalid !!!</script>',absent:['organiser','event','event_date']},
 {id:'metadata-only',label:true,html:doc('Northstar',`<p>Information about our services.</p><script>const s=document.createElement('script');s.type='application/ld+json';s.textContent=${jsString(schema('metadata-only'))};document.head.appendChild(s);</script>`),fields:expected('metadata-only')},
 {id:'dense-shell',label:true,html:doc('Northstar',`<div id="root">${'Welcome to our website. Please explore our general business information and resources. '.repeat(25)}</div><script>${renderScript('dense-shell')}</script>`),fields:expected('dense-shell')},
 {id:'cancelled',label:true,html:doc('Northstar','<script type="application/ld+json">'+schema('cancelled').replace('"startDate":"2027-06-11"','"startDate":"2027-06-11","eventStatus":"https://schema.org/EventCancelled"')+'</script><p>We organise conferences and trade shows.</p>'),fields:{company:'Northstar Events',email:'hello@fixture-cancelled.test'},absent:['event','event_date']},
 {id:'denied',label:'failed',status:403,html:'',absent:['event','organiser','email']},
];
