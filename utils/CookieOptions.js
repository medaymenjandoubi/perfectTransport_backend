// options du cookie de session « token » : à utiliser pour le poser comme pour le supprimer (sans maxAge)
exports.cookieOptions = () => ({
    sameSite:process.env.PRODUCTION==='true'?"None":'Lax',
    maxAge:Number(process.env.COOKIE_EXPIRATION_DAYS) * 24 * 60 * 60 * 1000,
    httpOnly:true,
    secure:process.env.PRODUCTION==='true'?true:false
})
