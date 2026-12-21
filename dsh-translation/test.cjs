const {chromium}=require('playwright'),assert=require('node:assert/strict');
const [rows,body]=require('./patch.cjs').transforms();
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 const p=await browser.newPage();p.on('pageerror',e=>console.error(e.message));
 await p.setContent('<div id="root"></div>');
 for(const name of ['react','react-dom'])await p.addScriptTag({path:require('node:path').join(require('node:path').dirname(require.resolve(name)),'umd',name+'.production.min.js')});
 const code=body.suffix.split(';const OrcaDshBody=').pop();
 const q=rows.to.split('function q0(e){')[1].split('function OrcaSessionRows')[0];
 await p.route('**/*',route=>route.abort());
 await p.addScriptTag({content:'const Z=React,$={jsx:React.createElement,jsxs:React.createElement},OrcaOriginalReasoning=e=>e.markdown;const OrcaDshBody='+code+'\nconst wa=R6;function q0(e){'+q+
 'const OrcaSessionRows=e=>e.open?React.createElement(R6,e):null,root=ReactDOM.createRoot(document.querySelector("#root"));window.show=e=>root.render(React.createElement(q0,e));'});
 let calls=0,fail=false;
 await p.route('https://edge.microsoft.com/**',route=>{calls++;return route.fulfill({status:fail?503:200,headers:{'Access-Control-Allow-Origin':'*'},json:[{translations:[{text:'测试通过了。'}]}]})});
 const show=async(agent='dsh',opts={})=>{await p.evaluate(e=>show(e),{session:{agent},open:true,isVisible:true,markdown:'The test passed.',...opts});await p.waitForTimeout(100)};
 await show('codex');await show('dsh',{open:false});await show('dsh',{isVisible:false});await show('dsh',{markdown:'password: fake'});await show('dsh',{streaming:true});assert.equal(calls,0);
 await show();await p.getByText('查看原文').click({timeout:2500});await p.getByText('The test passed.',{exact:false}).waitFor({timeout:2000});await p.getByText('查看译文').click();assert.equal(calls,1);
 fail=true;await show('dsh',{markdown:'Another paragraph.'});fail=false;await p.getByText('重试').click({timeout:2000});await p.getByText('测试通过了。').waitFor({timeout:2000});assert.equal(calls,3);
 await p.evaluate(()=>{window.fetch=(u,o)=>new Promise(()=>{o.signal.addEventListener('abort',()=>window.cancelled=true)})});
 await show('dsh',{markdown:'Cancel this.'});await show('dsh',{open:false});assert(await p.evaluate(()=>window.cancelled));console.log('PASS isolation, streaming, protected input, switch, retry, cancellation')
 }finally{await browser.close()}
})()
