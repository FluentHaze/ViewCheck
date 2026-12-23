// Fixed script, executed in a dedicated isolated world. No user-provided code.
const inspectScript = `(() => {
  const root=document.documentElement,body=document.body, width=innerWidth;
  const issues=[];
  const locate=el=>{
    const name=el.tagName?.toLowerCase()||"element";
    return (name+(el.id?"#"+el.id:"")+(typeof el.className==="string"&&el.className.trim()?"."+el.className.trim().split(/\\s+/).slice(0,3).join("."):"")).slice(0,180);
  };
  const docWidth=Math.max(root?.scrollWidth||0,body?.scrollWidth||0);
  if(docWidth>width+2) {
    let suspects=[];
    for(const el of Array.from(document.querySelectorAll("body *")).slice(0,5000)){
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      if(r.width>0&&r.height>0&&r.right>width+2&&s.visibility!=="hidden"&&s.display!=="none")suspects.push({el,right:r.right});
    }
    suspects.sort((a,b)=>b.right-a.right);
    issues.push({kind:"overflow",message:"页面内容宽度 "+docWidth+"px 超过视口 "+width+"px（+"+(docWidth-width)+"px）",target:suspects.length?locate(suspects[0].el):"document"});
  }
  let count=0,brokenAnchors=0;
  for(const el of Array.from(document.querySelectorAll("body *")).slice(0,5000)){
    const s=getComputedStyle(el),r=el.getBoundingClientRect();
    if(r.width<1||r.height<1||s.visibility==="hidden"||s.display==="none"||r.bottom<0||r.top>innerHeight||r.right<0||r.left>width)continue;
    if(count<20&&Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim())&&(
       (["hidden","clip"].includes(s.overflowX)&&el.scrollWidth>el.clientWidth+2)||
       (["hidden","clip"].includes(s.overflowY)&&el.scrollHeight>el.clientHeight+2))){
      issues.push({kind:"clipping",message:"有直接文本的元素内容超出裁切容器（可能是有意的省略或裁切）",target:locate(el)});count++;
    }
    if(brokenAnchors<15&&el.tagName==="A"){
      const raw=el.getAttribute("href")||"";
      if(raw.startsWith("#")&&raw.length>1&&!raw.startsWith("#/")&&!raw.startsWith("#!")){
        let id;try{id=decodeURIComponent(raw.slice(1))}catch{}
        if(id&&!document.getElementById(id)&&!document.getElementsByName(id).length){
          issues.push({kind:"anchor",message:"当前 DOM 未找到站内锚点 "+raw.slice(0,100)+"（可能依赖动态渲染）",target:locate(el)});brokenAnchors++;
        }
      }
    }
  }
  return {width,height:innerHeight,dpr:devicePixelRatio,issues,title:document.title.slice(0,200)};
})()`;
module.exports = { inspectScript };
