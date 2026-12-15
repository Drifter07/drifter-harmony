// Remember only the language. Projects, recordings and playback stay in memory.
function setupLanguage(){
  const storageKey='drifter-harmony.language';
  const buttons=Array.from(document.querySelectorAll('[data-locale]'));
  const labels=[];
  for(const el of document.querySelectorAll('[data-zh]')){
    const english=el.textContent;
    labels.push(()=>{el.textContent=tr(english,el.dataset.zh);});
  }
  for(const attr of ['title','aria-label']){
    for(const el of document.querySelectorAll('[data-zh-'+attr+']')){
      const english=el.getAttribute(attr),chinese=el.getAttribute('data-zh-'+attr);
      labels.push(()=>el.setAttribute(attr,tr(english,chinese)));
    }
  }
  function apply(){
    document.documentElement.lang=tr('en','zh-CN');
    for(const label of labels)label();
    for(const button of buttons)
      button.setAttribute('aria-pressed',button.dataset.locale===currentLocale);
  }
  for(const button of buttons)button.onclick=()=>{
    if(currentLocale===button.dataset.locale)return;
    currentLocale=button.dataset.locale;
    try{localStorage.setItem(storageKey,currentLocale);}catch{}
    apply();
    refreshStudioLabels();
    refreshTimelineLabels();describeView();
    $('toast').hidden=true;
  };
  apply();
}
