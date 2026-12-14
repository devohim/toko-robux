// Vercel Serverless Function: cek profil Roblox (data publik)
export default async function handler(req, res) {
  const name = String(req.query.username || "").trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
    return res.status(400).json({ error: "username tidak valid" });
  }

  const r = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true })
  });
  const d = (await r.json()).data?.[0];
  if (!d) return res.status(404).json({ error: "tidak ditemukan" });

  const t = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${d.id}&size=150x150&format=Png&isCircular=false`);
  const avatar = (await t.json()).data?.[0]?.imageUrl || "";

  res.setHeader("Cache-Control", "s-maxage=300");
  return res.status(200).json({ id: d.id, name: d.name, displayName: d.displayName, avatar });
}
