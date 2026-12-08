(async () => {
  if (!game.user.isGM || (game.users.activeGM && game.users.activeGM.id !== game.user.id)) {
    return ui.notifications.warn("Ассеты загружает активный ведущий.");
  }
  if (globalThis.arenaVojnaDownloadingMap) return ui.notifications.warn("Докачка уже идёт.");
  globalThis.arenaVojnaDownloadingMap = true;
const BASE = "https://r2-public.forgotten-adventures.net/assets/free_assets/";
const TERRAIN = {"trenches":[[[3,8],[6,8],[6,11],[9,11],[9,13],[5,13],[5,10],[3,10]],[[15,9],[19,9],[19,7],[21,7],[21,10],[20,10],[20,12],[15,12]],[[6,17],[9,17],[9,16],[15,16],[15,18],[11,18],[11,19],[6,19]]],"heights":[[30,[[4,4],[8,4],[9,6],[8,8],[5,8],[4,7]]],[30,[[17,14],[21,14],[22,17],[20,19],[17,18],[16,16]]],[15,[[10,10],[14,10],[15,11],[15,14],[14,15],[10,15],[9,14],[9,12]]]],"ramps":[[[4,6],[5,6]],[[10,6],[8,6]],[[22.7,16.5],[21.5,16.5]],[[15,17],[16.7,16.5]],[[10,9],[10.8,10.8]],[[13.1,16],[13.1,14.1]]],"cover":[[[10,10],[12,10]],[[14,10],[15,11],[15,12.4]],[[9,13],[9,14],[10.5,15]],[[3.5,15],[5,15]],[[19,4.7],[21,4.7]],[[11,6],[12.8,6],[12.8,7]],[[15,20],[17,20]]],"exits":[[3.4,9,false],[8.6,12,false],[15.4,10.4,false],[20.4,7.6,true],[6.4,18,false],[14.1,17.3,false]],"sources":{"crate":"!Core_Settlements/Decor/Storage/Boxes_and_Crates/Crates/Crate_Wood_Dark_A_1x1.webp","stairs":"!Core_Settlements/Structures/Building/Stairs_and_Ladders/Stairs_Stone/Stairs_Stone_Earthy_B_1x2.webp","stone":"!Core_Settlements/Textures/Stone_Floors/Rock_Tiles_A_01.jpg","wood":"!Core_Settlements/Textures/Wooden_Floors/Wooden_Flooring_C_Light.jpg","dirt":"Woodlands/!Wilderness/Textures/Dirt/Dirt_C_01.jpg","leaves":"Woodlands/!Wilderness/Textures/Forest/Forest_Floor_Leaves_A_01.jpg","grass":"Woodlands/!Wilderness/Textures/Grass/Grass_A_01.jpg"}};

const slug = part => encodeURIComponent(part).replaceAll('!','%21');
const urlPath = path => path.split("/").map(slug).join("/");
const filename = path => decodeURIComponent(path.split("/").filter(Boolean).at(-1) ?? "");

function serverFiles(picker) {
  const source = "data";
  const lists = new Map();
  const established = new Set([""]);
  async function browse(dir) {
    if (!lists.has(dir)) lists.set(dir,await picker.browse(source,dir));
    return lists.get(dir);
  }
  async function locate(dir, create) {
    let parent = "";
    for (const part of dir.split("/").filter(Boolean)) {
      const step = parent ? parent+"/"+part : part;
      if (!established.has(step)) {
        const listing = await browse(parent);
        if (!listing.dirs.some(path => filename(path) === part)) {
          if (!create) return false;
          const result = await picker.createDirectory(source,step);
          if (result?.error) {
            lists.delete(parent);
            const updated = await browse(parent);
            if (!updated.dirs.some(path => filename(path) === part)) throw new Error(result.error);
          }
          lists.delete(parent);
        }
        established.add(step);
      }
      parent = step;
    }
    return true;
  }
  function split(path) {
    const edge = path.lastIndexOf("/");
    return [path.slice(0,edge),path.slice(edge+1)];
  }
  async function has(path) {
    const [dir,name] = split(path);
    if (!await locate(dir,false)) return false;
    return (await browse(dir)).files.some(file => filename(file) === name);
  }
  async function add(path,blob) {
    if (await has(path)) return false;
    const [dir,name] = split(path);
    await locate(dir,true);
    const result = await picker.upload(source,dir,new File([blob],name,{ type:blob.type }),{}, { notify:false });
    if (!result?.path || result.error) throw new Error(result?.error || `Сервер не принял ${name}.`);
    lists.delete(dir);
    return true;
  }
  return { has,add };
}

async function fetchFile(path,fetcher) {
  const response = await fetcher(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${filename(path)}`);
  return response.blob();
}

async function prepareWarMap(picker,fetcher=fetch,render=renderMap) {
  const files = serverFiles(picker);
  const floor = "arena-vojna/assets/pole-boya.webp";
  const crate = "arena-vojna/assets/loot.webp";
  const [floorReady,crateReady] = await Promise.all([files.has(floor),files.has(crate)]);
  let copied = 0;
  if (!crateReady) {
    const blob = await fetchFile(BASE+urlPath(TERRAIN.sources.crate),fetcher);
    if (await files.add(crate,blob)) copied++;
  }
  if (!floorReady) {
    const textures = {};
    for (const [key,path] of Object.entries(TERRAIN.sources)) {
      if (key === "crate") continue;
      const local = "fa-nexus-assets/"+path;
      const exists = await files.has(local);
      const blob = await fetchFile((exists ? "" : BASE)+urlPath(exists ? local : path),fetcher);
      if (!exists && await files.add(local,blob)) copied++;
      textures[key] = blob;
    }
    if (await files.add(floor,await render(textures,TERRAIN))) copied++;
  }
  return { copied };
}

async function renderMap(blobs,terrain) {
  const size = 2400;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const images = {};
  try {
    for (const [key,blob] of Object.entries(blobs)) images[key] = await createImageBitmap(blob);
    const colors = {
      dirt: ["#39291d",.30], leaves:["#43321f",.41], grass:["#5b4628",.55],
      stone:["#6a5541",.37], wood:["#42301e",.40]
    };
    const patterns = {};
    for (const [key,[tint,alpha]] of Object.entries(colors)) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = key === "wood" ? 525 : 580;
      const paint = tile.getContext("2d");
      paint.drawImage(images[key],0,0,tile.width,tile.height);
      paint.globalAlpha = alpha;
      paint.fillStyle=tint;
      paint.fillRect(0,0,tile.width,tile.height);
      patterns[key] = ctx.createPattern(tile,"repeat");
    }
    const pos = ([x,y]) => [x*100,y*100];
    function outline(points,close=true) {
      ctx.beginPath();
      points.forEach((point,i) => i ? ctx.lineTo(...pos(point)) : ctx.moveTo(...pos(point)));
      if (close) ctx.closePath();
    }
    let seed = 220617;
    const random = () => {
      seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
      return seed/4294967296;
    };
    ctx.fillStyle = patterns.dirt;
    ctx.fillRect(0,0,size,size);
    for (let i=0; i<130; i++) {
      const x=random()*size,y=random()*size,r=125+random()*215;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x,y,r,0,2*Math.PI);
      ctx.clip();
      ctx.globalAlpha=.28;
      ctx.filter="blur(17px)";
      ctx.fillStyle=patterns[i%4 ? "leaves" : "grass"];
      ctx.fillRect(x-r,y-r,2*r,2*r);
      ctx.restore();
    }
    for (let i=0; i<1850; i++) {
      ctx.fillStyle=i%2 ? "#93775985" : "#20161080";
      ctx.fillRect(random()*size,random()*size,1+random()*9,1+random()*4);
    }
    for (const trench of terrain.trenches) {
      ctx.save();
      outline(trench);
      ctx.shadowBlur=16;
      ctx.shadowOffsetY=9;
      ctx.shadowColor="#0f0a08cb";
      ctx.fillStyle=patterns.dirt;
      ctx.fill();
      ctx.shadowBlur=ctx.shadowOffsetY=0;
      ctx.fillStyle="#100c0ac5";
      ctx.fill();
      ctx.lineWidth=11;
      ctx.strokeStyle="#91674a";
      ctx.stroke();
      ctx.restore();
    }
    for (const [x,y,vertical] of terrain.exits) {
      ctx.fillStyle=patterns.wood;
      const [w,h] = vertical ? [88,130] : [125,86];
      ctx.fillRect(x*100-w/2,y*100-h/2,w,h);
    }
    for (const [elevation,polygon] of terrain.heights) {
      ctx.save();
      const depth=elevation===30 ? 28 : 15;
      ctx.translate(6,depth);
      outline(polygon);
      ctx.fillStyle="#38281c";
      ctx.shadowBlur=16;
      ctx.shadowOffsetY=9;
      ctx.shadowColor="#100b08d8";
      ctx.fill();
      ctx.restore();
      outline(polygon);
      ctx.fillStyle=patterns.stone;
      ctx.fill();
      ctx.strokeStyle="#94754e";
      ctx.lineWidth=7;
      ctx.stroke();
    }
    for (const [[ax,ay],[bx,by]] of terrain.ramps) {
      ctx.save();
      ctx.translate((ax+bx)*50,(ay+by)*50);
      ctx.rotate(Math.atan2(bx-ax,ay-by));
      const height=Math.max(110,Math.hypot(bx-ax,by-ay)*100+21);
      ctx.drawImage(images.stairs,-45,-height/2,90,height);
      ctx.restore();
    }
    for (const chain of terrain.cover) {
      ctx.save();
      ctx.translate(8,10);
      outline(chain,false);
      ctx.strokeStyle="#211713a0";
      ctx.lineWidth=43;
      ctx.lineJoin="round";
      ctx.stroke();
      ctx.restore();
      for (let i=1;i<chain.length;i++) {
        const [ax,ay]=pos(chain[i-1]), [bx,by]=pos(chain[i]);
        const count=Math.ceil(Math.hypot(bx-ax,by-ay)/24);
        for (let n=0;n<=count;n++) {
          const x=ax+(bx-ax)*n/count+random()*7, y=ay+(by-ay)*n/count+random()*7;
          ctx.beginPath();
          for (let k=0;k<6;k++) {
            const angle=k*Math.PI/3, r=11+random()*11;
            const px=x+r*Math.cos(angle), py=y+.78*r*Math.sin(angle);
            if (k) ctx.lineTo(px,py);
            else ctx.moveTo(px,py);
          }
          ctx.closePath();
          ctx.fillStyle=n%3 ? "#a18b6f" : "#807466";
          ctx.fill();
          ctx.strokeStyle="#49382b";
          ctx.lineWidth=2;
          ctx.stroke();
        }
      }
    }
    const [x,y]=pos([12,12]);
    ctx.fillStyle="#2f211b";
    ctx.fillRect(x-9,y-62,8,78);
    ctx.beginPath();
    ctx.moveTo(x-1,y-60);
    ctx.lineTo(x+56,y-49);
    ctx.lineTo(x+44,y-29);
    ctx.lineTo(x-1,y-37);
    ctx.fillStyle="#a13b30";
    ctx.fill();
    return await new Promise((resolve,reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error("Не удалось сохранить фон.")),"image/webp",.92));
  } finally {
    for (const image of Object.values(images)) image.close();
  }
}

  try {
    ui.notifications.info("«Война»: проверяю фон и бесплатные ассеты.");
    const picker = foundry.applications.apps.FilePicker.implementation;
    const { copied } = await prepareWarMap(picker);
    ui.notifications.info(copied
      ? `Карта «Войны» готова. Добавлено файлов: ${copied}. Теперь запусти «Собрать сцену».`
      : "Карта «Войны» уже на сервере. Можно запускать «Собрать сцену».");
  } catch (error) {
    console.error("Война: докачка ассетов",error);
    ui.notifications.error(`Не удалось докачать карту: ${error.message}`);
  } finally {
    globalThis.arenaVojnaDownloadingMap = false;
  }
})();
