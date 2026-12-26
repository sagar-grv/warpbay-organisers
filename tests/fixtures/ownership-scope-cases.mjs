// Deliberately constructed, labelled regressions: not real-world accuracy estimates.
const root="https://northstar.test/";
const doc=(path,title,body)=>({url:root+path,ok:true,code:200,html:`<title>${title}</title><meta property="og:site_name" content="Northstar Events"><body>${body}</body>`});
export const ownershipCases=[
 {name:"Service object is not an organised conference",expected:null,pages:[doc("","Northstar","We organise exhibition logistics and transport.")]},
 {name:"Customer role is not the website's role",expected:null,pages:[doc("","Northstar","Trusted by leading conference organisers around the world.")]},
 {name:"Similar brand prefix is a different named organiser",expected:null,pages:[doc("","Northstar Events","Technology Summit is organised by Northstar Events Partners.")]},
 {name:"Editorial registration and sponsorship links are discovery only",expected:null,pages:[doc("blog/technology-summit-2027","Technology Summit 2027","Register Now. Become a sponsor. Technology leaders will gather.")]},
 {name:"Provider positioning blocks CTA-only edition override",expected:null,pages:[doc("","Northstar Software","We provide event software and event rentals."),doc("events/industrial-summit","Industrial Summit 2027","Visitor registration. Register Now. Become a sponsor. Exhibitor list.")]},
 {name:"Customer testimonial does not declare the site's role",expected:null,pages:[doc("","Northstar","<section class='testimonials'><h2>What our clients say</h2><blockquote>We organise conferences and trade shows. Register Now.</blockquote></section>")]},
 {name:"Explicit first-party production",expected:true,pages:[doc("","Northstar Events","We organise international trade shows and conferences.")]},
 {name:"Literal whole name and legal suffix",expected:true,pages:[doc("","Northstar Events","Technology Summit is organised by Northstar Events Pvt Ltd.")]},
 {name:"Explicit real role after misleading earlier clause",expected:true,pages:[doc("","Northstar Events","We organise exhibition logistics. We organise conferences and summits for the manufacturing industry.")]},
 {name:"Provider with explicit separate ownership remains an organiser",expected:true,pages:[doc("","Northstar Events","We provide event software."),doc("our-events","Northstar Events | Industry Conferences","Northstar Events hosts international conferences.")]},
 {name:"Dedicated official event brand with named legal organiser remains supported",expected:true,pages:[{url:"https://industrialfest.test/",ok:true,code:200,html:"<title>Industrial Fest 2027 | B2B Technology Event</title><p>Industrial Fest 2027. Organised by: Innovation Council. Express your interest. Sponsors and speakers.</p>"}]},
 {name:"Keyword qualification without owner remains separate",expected:null,pages:[doc("","Northstar","Upcoming Events. Get Your Pass. Book Your Spot. Visit Website. Event Calendar.")]},
 {name:"Known provider remains a negative decision",expected:false,pages:[doc("","Northstar","We provide event software and event rentals.")]},
];
