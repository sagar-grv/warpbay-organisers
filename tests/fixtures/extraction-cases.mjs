// Hand-labelled, synthetic documents. No private websites or live requests.
const script=data=>'<script type="application/ld+json">'+JSON.stringify(data)+'</script>';
const home='https://northstar.test/';
const owner={'@type':'Organization',name:'Northstar Events',url:home};
const event=(name,date,other={})=>({'@type':'Event',name,startDate:date,organizer:owner,...other});
const page=(url,html)=>({url,html,ok:true,code:200});
export const now=new Date('2026-12-26T12:00:00Z');
export const cases=[
 {
  name:'Referenced graph with company contact point and office separate from venue',
  pages:[page(home,'<meta property="og:site_name" content="Northstar Events">'+script({'@graph':[
   {'@type':'https://schema.org/Organization','@id':'#owner',name:'Northstar Events',url:home,contactPoint:{'@id':'#business'},address:{'@id':'#office'}},
   {'@id':'#business',contactType:'general inquiries',email:'sales@northstar.test',telephone:'+91 22 4100 2345'},
   {'@id':'#office',streetAddress:'18 Harbour Road',addressLocality:'Mumbai',addressRegion:'Maharashtra',addressCountry:{'@id':'#country'}},
   {'@id':'#country',name:'India'},
   {'@type':'https://schema.org/BusinessEvent','@id':'#conference',name:'Manufacturing Summit',startDate:'2027-06-11',endDate:'2027-06-12',organizer:{'@id':'#owner'},location:{'@id':'#venue'},url:'/summit'},
   {'@id':'#venue',name:'Convention Hall',address:{'@id':'#venue-address'}},
   {'@id':'#venue-address',addressLocality:'Pune',addressRegion:'Maharashtra',addressCountry:{'@id':'#country'}}
  ]})+'<p>We organise conferences.</p>')],
  expected:{company:'Northstar Events',email:'sales@northstar.test',phone:'+91 22 4100 2345',city:'Mumbai',state:'Maharashtra',country:'India',event:'Manufacturing Summit',event_date:'2027-06-11',event_end:'2027-06-12',event_venue:'Convention Hall',event_city:'Pune',event_country:'India',event_region:'Maharashtra'}
 },
 {
  name:'Sponsor contacts and support channels excluded, first-party contact recovered',
  pages:[page(home,'<title>Northstar Events</title>'+script(owner)+'<section class="sponsors"><h2>Sponsors</h2><p>info@northstar.test</p><a href="tel:+919999999999">Representative phone</a></section><footer><a href="mailto:privacy@northstar.test">Privacy</a></footer>'),page(home+'get-in-touch','<main><section><h2>Company contacts</h2><p>Business email: hello@northstar.test</p><p>Phone: +91 22 4100 2345</p></section><section class="speaker-contacts"><h2>Speakers</h2><p>Contact: sales@northstar.test</p></section></main>')],
  expected:{company:'Northstar Events',email:'hello@northstar.test',phone:'+91 22 4100 2345'},sources:{email:home+'get-in-touch',phone:home+'get-in-touch'}
 },
 {
  name:'Participant contact and unrelated sponsor phone must remain blank',
  pages:[page(home,'<title>Northstar Events</title>'+script(owner)+'<section><h2>Meet our speakers</h2><article class="speaker-card"><p>info@northstar.test</p><a href="mailto:info@northstar.test">Email speaker</a></article></section><footer><section class="venue"><h2>Venue contact</h2><a href="tel:+912241002345">Call venue</a></section></footer>')],
  expected:{company:'Northstar Events'},absent:['email','phone']
 },
 {
  name:'Navigation label is not an ownership relationship to a listing',
  pages:[page(home,'<title>Industry calendar</title><nav><a href="/events">Our Events</a></nav><article class="event-card"><h3>Third-party Manufacturing Summit</h3><time datetime="2027-04-09">9 April</time><a href="/register">Register Now</a></article>')],
  expected:{},absent:['event','organiser','event_date'],unowned:true
 },
 {
  name:'Date ranges from owned visible event cards',
  pages:[page(home,'<title>Northstar Events</title>'+script(owner)+'<section><h2>Our Events</h2><article class="event-card"><h3>Packaging Expo</h3><p>15–17 September 2027</p><span class="venue">Trade Centre</span><a href="/expo">Visit Website</a></article></section>')],
  expected:{event:'Packaging Expo',event_date:'15 September 2027',event_end:'17 September 2027',event_venue:'Trade Centre',event_website:home+'expo'}
 },
 {
  name:'Same event across pages has one identity and per-field provenance',
  pages:[page(home,script([owner,event('Materials Expo','2027-08-09',{location:{name:'Trade Hall'}})])),page(home+'materials',script([owner,event('Materials Expo','9 August 2027',{endDate:'2027-08-11',location:{name:'Trade Hall',address:{addressLocality:'Delhi',addressCountry:'India'}},url:'/materials'})]))],
  expected:{event:'Materials Expo',event_venue:'Trade Hall',event_end:'2027-08-11',event_city:'Delhi',event_country:'India',event_website:home+'materials'},events:1,sources:{event_city:home+'materials',event_end:home+'materials'}
 },
 {
  name:'Placeholders and future edition year do not fabricate contact or upcoming date',
  pages:[page(home,script([{...owner,email:'privacy@northstar.test',telephone:'+91 0000000000',address:{addressLocality:'N/A',addressCountry:'Unknown'}},event('Technology Summit','2027')]))],
  expected:{company:'Northstar Events'},absent:['email','phone','city','country','event','event_date']
 },
 {
  name:'Cancelled event not listed as upcoming, no third-party contacts from event schema',
  pages:[page(home,script([owner,event('Cancelled Expo','2027-05-09',{eventStatus:'https://schema.org/EventCancelled',sponsor:{'@type':'Organization',name:'Sponsor',email:'sponsor@other.test'},location:{name:'Hall C'}})]))],
  expected:{company:'Northstar Events'},absent:['event','event_date','email']
 },
 {
  name:'Matching name on a different URL does not establish ownership',
  pages:[page(home,script([owner,event('Unrelated Trade Show','2027-01-09',{organizer:{name:'Northstar Events',url:'https://different.test/'}})]))],
  expected:{company:'Northstar Events'},absent:['event','event_date'],unowned:true
 },
 {
  name:'Conflicting multi-venue structured locations are not collapsed to a random city',
  pages:[page(home,script([owner,event('Multi-city Trade Show','2027-09-09',{location:[{name:'Hall B',address:{addressLocality:'Mumbai'}},{name:'Hall C',address:{addressLocality:'Pune'}}]})]))],
  expected:{company:'Northstar Events',event:'Multi-city Trade Show'},absent:['event_venue','event_city']
 }
];
export function measure(extractor,combiner){
 const count={expected:0,correct:0,wrong:0,missing:0,forbidden:0,falseAttribution:0,correctBlank:0};
 for(const c of cases){const r=combiner(c.pages.map(p=>extractor(p,{now})));
  for(const [key,value] of Object.entries(c.expected)){count.expected++;if(r.fields[key]===value)count.correct++;else if(r.fields[key])count.wrong++;else count.missing++;}
  for(const key of c.absent||[]){count.forbidden++;if(r.fields[key])count.falseAttribution++;else count.correctBlank++;}
 }
 return count;
}
