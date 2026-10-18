const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s/g,'_'))
});
const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } });

app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  let type = 'image';
  if (req.file.mimetype.startsWith('video')) type = 'video';
  if (req.file.mimetype.startsWith('audio')) type = 'audio';
  res.json({ url: '/uploads/' + req.file.filename, type });
});

// --- Storage ---
function load(name, def){ try{ if(fs.existsSync(name)) return JSON.parse(fs.readFileSync(name,'utf8')||''); }catch(e){} return def; }
function save(name, data){ try{ fs.writeFileSync(name, JSON.stringify(data)); }catch(e){} }
let serverMessages = load('messages.json', []);
let serverStatuses = load('statuses.json', []);
let allUsers = load('allUsers.json', []);
let lastSeen = load('lastSeen.json', {});

app.get('/api/health', (req,res)=> res.json({ ok:true, time: Date.now() }));

// Join / heartbeat - call every 10s to stay online
app.post('/api/join', (req,res)=>{
  const name = (req.body.name||'').trim();
  if(!name) return res.status(400).json({error:'No name'});
  if(!allUsers.includes(name)){ allUsers.push(name); save('allUsers.json', allUsers); }
  lastSeen[name] = Date.now(); save('lastSeen.json', lastSeen);
  res.json({ ok:true });
});

app.get('/api/users', (req,res)=>{
  const now = Date.now();
  const list = allUsers.map(n=>({ name:n, online: (now - (lastSeen[n]||0)) < 20000, lastSeen: lastSeen[n]||null }));
  res.json(list);
});

app.get('/api/messages', (req,res)=> res.json(serverMessages.slice(-1000)));
app.get('/api/status', (req,res)=> res.json(serverStatuses));

app.post('/api/message', async (req,res)=>{
  const msg = req.body;
  if(!msg || !msg.from || !msg.to) return res.status(400).json({error:'Bad message'});
  if(!msg.id) msg.id = Date.now()+'-'+Math.random().toString(36).slice(2,8);
  if(serverMessages.find(x=>x.id===msg.id)) return res.json({ok:true, dup:true});
  serverMessages.push(msg); serverMessages = serverMessages.slice(-1000); save('messages.json', serverMessages);

  // Assistant reply
  if(msg.to === 'MayorChatZ Assistant'){
    let q = (msg.text||'').trim(); let lower = q.toLowerCase(); let replyText='';
    if(lower.includes('hello')||lower==='hi'||lower==='hey') replyText='Hello 💖! Ask me anything, e.g. Who is Wizkid? What is Nigeria?';
    else if(lower.includes('who are you')) replyText='I be MayorChatZ Assistant 🤖💖 — I fit answer questions using Wikipedia.';
    else {
      let searchTerm = q.replace(/^(who is|what is|tell me about|what\'s|who\'s|explain)\s+/i,'').replace(/\?/g,'').trim() || q;
      try{
        let sr = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchTerm)}&format=json&origin=*`);
        let sd = await sr.json();
        if(!sd.query || !sd.query.search.length) replyText=`I no find "${q}" for Wikipedia. Try another word.`;
        else {
          let title = sd.query.search[0].title;
          let sumR = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
          let sumD = await sumR.json();
          let ans = sumD.extract || sd.query.search[0].snippet.replace(/<[^>]*>/g,'');
          if(ans.length>800) ans = ans.slice(0,800)+'...';
          replyText = `📚 ${title}\n\n${ans}\n\nSource: Wikipedia`;
        }
      }catch(e){ replyText='Network wahala, try again.'; }
    }
    let reply = { id: Date.now()+'-a-'+Math.random().toString(36).slice(2,8), from:'MayorChatZ Assistant', to: msg.from, text: replyText, type:'text' };
    serverMessages.push(reply); serverMessages = serverMessages.slice(-1000); save('messages.json', serverMessages);
  }
  res.json({ok:true});
});

app.post('/api/status', (req,res)=>{
  const s = req.body;
  if(!s.id) s.id = Date.now()+'-'+Math.random().toString(36).slice(2,8);
  if(serverStatuses.find(x=>x.id===s.id)) return res.json({ok:true});
  serverStatuses.unshift(s); serverStatuses = serverStatuses.slice(0,100); save('statuses.json', serverStatuses);
  res.json({ok:true});
});

app.delete('/api/status/:id', (req,res)=>{
  serverStatuses = serverStatuses.filter(s=> s.id!==req.params.id && s.time!==req.params.id);
  save('statuses.json', serverStatuses); res.json({ok:true});
});

app.post('/api/clear', (req,res)=>{
  const { chat, user } = req.body;
  if(chat==='General Group') serverMessages = serverMessages.filter(m=> m.to!=='General Group');
  else serverMessages = serverMessages.filter(m=> !((m.from===user && m.to===chat)||(m.from===chat && m.to===user)));
  save('messages.json', serverMessages); res.json({ok:true});
});

app.listen(PORT, ()=> console.log('MayorChatZ running on '+PORT));
