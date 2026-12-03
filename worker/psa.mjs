const send = (status, body) => Response.json(body, {status,headers:{"Cache-Control":"no-store"}});
export async function lookupPsa(cert, env, get = fetch) {
  if (!/^\d{1,15}$/.test(cert)) return send(400,{message:"证书编号格式无效。"});
  if (!env.PSA_API_TOKEN) return send(503,{message:"本站尚未配置 PSA 官方查询凭证，可打开 PSA 官网查证。"});
  try {
    const response=await get("https://api.psacard.com/publicapi/cert/GetByCertNumber/"+cert,{
      headers:{Authorization:"Bearer "+env.PSA_API_TOKEN,Accept:"application/json"},signal:AbortSignal.timeout(10000)
    });
    if(!response.ok) return send(502,{message:"PSA 查询暂不可用，请稍后重试。"});
    const data=await response.json();
    const record=data.PSACert;
    if(!data.IsValidRequest || !record || String(record.CertNumber)!==cert)
      return send(404,{message:"PSA 未返回匹配的证书记录。"});
    const category=String(record.Category || "");
    const grade=String(record.CardGrade || record.GradeDescription || "").trim();
    if(!/\bcards?\b|^TCG$/i.test(category) || !grade || !record.Subject)
      return send(422,{message:"未能确认此记录为 PSA 评级卡，已跳过。"});
    return send(200,{cert,name:String(record.Subject),grade:"PSA "+grade,
      edition:[record.Year,record.Brand,record.CardNumber && "#"+record.CardNumber,record.Variety].filter(Boolean).join(" · "),
      source:"psa",reference:null});
  } catch {return send(502,{message:"PSA 查询超时或返回异常，请重试。"});}
}
