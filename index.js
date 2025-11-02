const fs = require('fs');
const express = require('express');
const bodyParser = require('body-parser');
const { Telegraf, Markup } = require('telegraf');
const TOKEN = process.env.BOT_TOKEN || '';
const ADMIN_KEY = process.env.ADMIN_KEY || 'change_me_admin_key';
const ADMIN_ID = process.env.ADMIN_ID || '';
const PORT = process.env.PORT || 3000;
const WEBHOOK_URL = process.env.WEBHOOK_URL || '';
const WEBHOOK_PATH = process.env.WEBHOOK_PATH || '/webhook';
const LANG = process.env.DEFAULT_LANG || 'ru';
const app = express();
app.use(bodyParser.json());
app.use(express.static('.'));
const DB_FILE = './db.json';
function readDB(){ try { return JSON.parse(fs.readFileSync(DB_FILE)); } catch(e){ return {orders:[], carts:{}}; } }
function writeDB(data){ fs.writeFileSync(DB_FILE, JSON.stringify(data,null,2)); }
let CATALOG = { meta: { name: 'Demo Shop', slogan: '' }, categories: {} };
try { CATALOG = JSON.parse(fs.readFileSync('./catalog.json')); } catch(e){ console.error('catalog.json load failed'); }
app.get('/admin', (req,res)=>{ const key = req.query.key || ''; if(key !== ADMIN_KEY) return res.status(401).send('Unauthorized'); res.sendFile(__dirname + '/admin.html'); });
app.get('/admin/orders', (req,res)=>{ const key = req.query.key || ''; if(key !== ADMIN_KEY) return res.status(401).json({ error: 'unauthorized' }); const db = readDB(); res.json(db.orders); });
app.post('/admin/update-catalog', (req,res)=>{ const key = req.query.key || ''; if(key !== ADMIN_KEY) return res.status(401).json({ error: 'unauthorized' }); const payload = req.body; fs.writeFileSync('catalog.json', JSON.stringify(payload, null,2)); res.json({ok:true}); });
app.get('/', (req,res)=>res.send(`${CATALOG.meta.name} - API`));
app.post(WEBHOOK_PATH, (req,res)=>{ res.json({ok:true}); });
app.listen(PORT, ()=>console.log('Server started on port', PORT));
if(!TOKEN){ console.warn('BOT_TOKEN not set.'); } else {
  const bot = new Telegraf(TOKEN);
  function mainKeyboard(lang){ return Markup.keyboard([['📋 Каталог','🧾 Корзина'], ['📍 Доставка','🏬 Самовывоз']]).resize(); }
  bot.start(async (ctx)=>{ const lang = (ctx.from && ctx.from.language_code && ctx.from.language_code.startsWith('en')) ? 'en' : LANG; await ctx.reply(`Добро пожаловать в ${CATALOG.meta.name}!\n${CATALOG.meta.slogan || ''}`, mainKeyboard(lang)); });
  bot.hears(['📋 Каталог','📋 Catalog'], async (ctx)=>{ const cats = Object.keys(CATALOG.categories || {}); if(!cats.length) return ctx.reply('Каталог пуст.'); await ctx.reply('Категории:', Markup.keyboard(cats.map(c=>[c])).resize()); });
  bot.on('text', async (ctx)=>{
    const text = ctx.message.text;
    const lang = (ctx.from && ctx.from.language_code && ctx.from.language_code.startsWith('en')) ? 'en' : LANG;
    if(CATALOG.categories && CATALOG.categories[text]){
      const items = CATALOG.categories[text];
      for(let i=0;i<items.length;i++){
        const it = items[i];
        const caption = `${i+1}. ${it.title} - ${it.price}₽\n${it.weight}\n${it.ingredients}\n\n${it.description}`;
        try{ if(it.image && require('fs').existsSync(it.image)) await ctx.replyWithPhoto({ source: it.image }, { caption }); else await ctx.reply(caption); } catch(e){ await ctx.reply(caption); }
      }
      await ctx.reply('Чтобы добавить: отправьте "add <номер>"', Markup.keyboard([['🧾 Корзина','⬅️ Назад']]).resize());
      return;
    }
    if(text.startsWith('add ')){
      const num = parseInt(text.split(' ')[1],10)-1;
      const cat = Object.keys(CATALOG.categories)[0] || '';
      const item = (CATALOG.categories[cat]||[])[num];
      if(!item) return ctx.reply('Неверный номер.');
      const db = readDB(); const uid = String(ctx.from.id); db.carts[uid] = db.carts[uid] || []; db.carts[uid].push({ item: item, qty: 1 }); writeDB(db); return ctx.reply('Добавлено в корзину.');
    }
    if(text === '🧾 Корзина' || text === '🧾 Cart'){
      const db = readDB(); const uid = String(ctx.from.id); const cart = db.carts[uid] || []; if(!cart.length) return ctx.reply('Ваша корзина пуста.'); let sum=0; let out='Ваша корзина:\n\n'; cart.forEach((c,i)=>{ out += `${i+1}. ${c.item.title} — ${c.item.price}₽ x${c.qty}\n`; sum += c.item.price * c.qty; }); out += `\nИтого: ${sum}₽\n\nОплатить: отправьте "pay".`; await ctx.reply(out); return; }
    if(text === 'pay' || text === 'оплатить'){ const db = readDB(); const uid = String(ctx.from.id); const cart = db.carts[uid] || []; if(!cart.length) return ctx.reply('Корзина пуста.'); const sum = cart.reduce((s,c)=>s+c.item.price*c.qty,0); const order = { id: Date.now(), userId: uid, cart, sum, status: 'pending' }; db.orders.push(order); db.carts[uid]=[]; writeDB(db); await ctx.reply(`Заказ #${order.id} создан. Сумма: ${sum}₽`); await ctx.reply('Оплатите вручную: отправьте фото чека или используйте QR: https://example.com/qr'); if(ADMIN_ID){ try{ await ctx.telegram.sendMessage(ADMIN_ID, `Новый заказ #${order.id} — ${sum}₽`); }catch(e){} } return; }
    return ctx.reply('Не понял. Используйте меню.');
  });
  if(WEBHOOK_URL && WEBHOOK_PATH){ (async ()=>{ try{ await bot.launch({ webhook: { domain: WEBHOOK_URL, hookPath: WEBHOOK_PATH } }); console.log('Bot launched (webhook)'); }catch(e){ console.error('Webhook start error', e); } })(); } else { bot.launch().then(()=>console.log('Bot polling started')).catch(e=>console.error(e)); }
}
