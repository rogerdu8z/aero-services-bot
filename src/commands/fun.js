const { MessageFlags } = require("discord.js");
const ui = require("../core/ui");
const { pick, randInt, truncate, bar } = require("../core/util");

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const winner = b => LINES.find(l => b[l[0]] && l.every(i => b[i] === b[l[0]]));
const ANSWERS = ["Oui, sans aucun doute.", "C'est certain.", "Très probablement.", "Les signes disent oui.", "Redemande plus tard.", "Difficile à dire…", "Je ne parierais pas dessus.", "Peu probable.", "Non.", "Certainement pas."];
const PFC = { pierre: "🪨", feuille: "📄", ciseaux: "✂️" }, BEATS = { pierre: "ciseaux", feuille: "pierre", ciseaux: "feuille" };

module.exports = {
  category: "fun",
  commands: [
    { name: "8ball", aliases: ["boule"], desc: "Poser une question à la boule magique", options: [{ name: "question", type: "text", required: true, desc: "Ta question" }], examples: ["8ball Vais-je gagner ?"], async run(ctx, { question }) { return ctx.reply(ctx.card({ title: "🎱 Boule magique", desc: `> ${truncate(question, 500)}\n\n**${pick(ANSWERS)}**`, time: false })); } },
    { name: "piece", aliases: ["coinflip", "pileouface"], desc: "Lancer une pièce", async run(ctx) { return ctx.reply(ctx.card({ desc: `🪙  La pièce tombe sur **${pick(["pile", "face"])}** !`, time: false })); } },
    { name: "de", aliases: ["dice", "roll"], desc: "Lancer un ou plusieurs dés", options: [{ name: "faces", type: "int", min: 2, max: 1000, desc: "Nombre de faces (6 par défaut)" }, { name: "nombre", type: "int", min: 1, max: 10, desc: "Nombre de dés" }], examples: ["de 20", "de 6 3"], async run(ctx, { faces = 6, nombre = 1 }) { const r = Array.from({ length: nombre }, () => randInt(1, faces)); return ctx.reply(ctx.card({ desc: `🎲  **${r.join(" + ")}**${nombre > 1 ? ` = **${r.reduce((a, b) => a + b)}**` : ""}  (dé à ${faces} faces)`, time: false })); } },
    { name: "choisir", aliases: ["choose"], desc: "Laisser le bot choisir : option 1 | option 2 | option 3", options: [{ name: "options", type: "text", required: true, desc: "Choix séparés par |" }], examples: ["choisir pizza | burger | sushi"], async run(ctx, { options }) { const l = options.split("|").map(s => s.trim()).filter(Boolean); if (l.length < 2) ctx.fail("Donne au moins deux choix séparés par `|`."); return ctx.reply(ctx.card({ desc: `🤔  Je choisis… **${pick(l)}** !`, time: false })); } },
    { name: "pfc", aliases: ["rps"], desc: "Pierre, feuille, ciseaux contre le bot", options: [{ name: "coup", type: "choice", choices: Object.keys(PFC), required: true, desc: "Ton coup" }], examples: ["pfc pierre"], async run(ctx, { coup }) { const b = pick(Object.keys(PFC)), r = coup === b ? ["Égalité !", ui.C.warn] : BEATS[coup] === b ? ["Tu gagnes ! 🎉", ui.C.ok] : ["J'ai gagné ! 😎", ui.C.error]; return ctx.reply(ctx.card({ color: r[1], title: r[0], desc: `Toi ${PFC[coup]}  ·  ${PFC[b]} Moi`, time: false })); } },
    { name: "love", aliases: ["ship"], desc: "Calculer la compatibilité entre deux membres", options: [{ name: "membre", type: "member", required: true, desc: "Premier membre" }, { name: "autre", type: "member", desc: "Deuxième membre (toi par défaut)" }], examples: ["love @membre"], async run(ctx, { membre, autre = ctx.member }) { const [a, b] = [membre.id, autre.id].sort(), n = Number((BigInt(a) * 31n + BigInt(b) * 17n) % 101n); return ctx.reply(ctx.card({ color: 0xff73fa, title: "💘 Compatibilité", desc: `${membre} et ${autre}\n\n${bar(n / 100, 16)}  **${n} %**`, time: false })); } },
    {
      name: "morpion", aliases: ["tictactoe", "ttt"], desc: "Jouer au morpion contre un membre ou contre le bot", options: [{ name: "adversaire", type: "member", desc: "Adversaire (le bot par défaut)" }], examples: ["morpion @membre"], cooldown: 10,
      async run(ctx, { adversaire }) {
        if (adversaire?.id === ctx.user.id) ctx.fail("Tu ne peux pas jouer contre toi-même.");
        const bot = !adversaire || adversaire.id === ctx.client.user.id; if (adversaire?.user.bot && !bot) ctx.fail("Ce bot ne sait pas jouer 😅");
        const p = [ctx.user.id, bot ? ctx.client.user.id : adversaire.id], sign = ["❌", "⭕"], b = Array(9).fill(null); let turn = 0, end = null;
        const view = () => ({
          content: "", embeds: [ctx.card({ title: "⭕ Morpion ❌", desc: `❌ <@${p[0]}>  contre  ⭕ <@${p[1]}>\n\n${end || `Au tour de <@${p[turn]}> ${sign[turn]}`}`, time: false })],
          components: [0, 3, 6].map(r => ui.row([0, 1, 2].map(c => { const v = b[r + c], w = winner(b)?.includes(r + c); return ui.button(`_c${r + c}`, v ? null : "\u200b", w ? "green" : v === "❌" ? "red" : v ? "blue" : "grey", v || undefined, !!end || !!v); }))),
        });
        const play = i => { b[i] = sign[turn]; if (winner(b)) end = `🏆 <@${p[turn]}> a gagné !`; else if (b.every(Boolean)) end = "🤝 Match nul !"; else turn = 1 - turn; };
        const think = () => { const free = b.map((v, i) => (v ? -1 : i)).filter(i => i >= 0); for (const s of ["⭕", "❌"]) for (const i of free) { b[i] = s; const w = winner(b); b[i] = null; if (w) return i; } return free.includes(4) ? 4 : pick(free); };
        const msg = await ctx.reply(view()), col = msg.createMessageComponentCollector({ idle: 120e3 });
        col.on("collect", c => {
          const err = !p.includes(c.user.id) ? "Tu ne joues pas dans cette partie." : c.user.id !== p[turn] ? "Ce n'est pas ton tour." : null;
          if (err) return c.reply({ content: err, flags: MessageFlags.Ephemeral }).catch(() => {});
          const i = Number(c.customId.slice(2)); if (b[i] || end) return c.deferUpdate().catch(() => {});
          play(i); if (bot && !end) play(think());
          c.update(view()).catch(() => {}); if (end) col.stop("fini");
        });
        col.on("end", (_, why) => { if (why === "idle") { end = "⌛ Partie abandonnée."; msg.edit(view()).catch(() => {}); } });
      },
    },
    {
      name: "devine", aliases: ["guess"], desc: "Deviner un nombre entre 1 et 100 : le premier du salon gagne", cooldown: 15,
      async run(ctx) {
        const n = randInt(1, 100); let tries = 0; await ctx.reply(ctx.card({ title: "🔢 Devine le nombre", desc: "J'ai choisi un nombre entre **1** et **100**.\nÉcris tes propositions ici, vous avez 60 secondes !" }));
        const col = ctx.channel.createMessageCollector({ time: 60e3, filter: m => !m.author.bot && /^\d{1,3}$/.test(m.content.trim()) });
        col.on("collect", m => { const g = Number(m.content); tries++; if (g === n) { col.stop("ok"); m.reply({ embeds: [ui.ok(ctx.guild, `Bravo ${m.author} ! C'était **${n}**, trouvé en ${tries} essais.`)] }).catch(() => {}); } else m.react(g < n ? "⬆️" : "⬇️").catch(() => {}); });
        col.on("end", (_, why) => { if (why === "time") ctx.channel.send({ embeds: [ui.warn(ctx.guild, `Temps écoulé ! C'était **${n}**.`)] }).catch(() => {}); });
      },
    },
  ],
};
