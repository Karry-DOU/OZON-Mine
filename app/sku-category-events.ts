const eventKey='kroom:sku-categories:changed';

// Share only the revision. Each tab reads the categories under its own account.
export function subscribeToCategoryChanges(reload:()=>void){
  let channel:BroadcastChannel|undefined;
  try{
    channel=new BroadcastChannel(eventKey);
    channel.onmessage=reload;
  }catch{/* Some embedded browsers deny BroadcastChannel. */}
  const storage=(e:StorageEvent)=>{if(e.key===eventKey)reload();};
  if(!channel)window.addEventListener('storage',storage);
  return {
    publish(revision:number){
      try{channel?.postMessage(revision);}catch{/* The current tab already has the saved snapshot. */}
      // Also reach peers restricted to storage events.
      try{localStorage.setItem(eventKey,String(revision));}catch{/* Visibility refresh works with storage disabled. */}
    },
    close(){
      if(channel)channel.close();
      else window.removeEventListener('storage',storage);
    }
  };
}
