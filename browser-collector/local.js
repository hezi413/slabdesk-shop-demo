"use strict";
// Signal only; never read inventory DOM, credentials, cookies, or page storage.
function checkLocalQueue(){chrome.runtime.sendMessage({type:'check'}).catch(()=>{});}
window.addEventListener('slab-market-ready',checkLocalQueue);
checkLocalQueue();
