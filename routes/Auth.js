const express=require('express')
const router=express.Router()
const authController=require("../controllers/Auth")
const { verifyToken } = require('../middleware/VerifyToken')
const { authLimiters } = require('../middleware/RateLimit')

// Visiteur sans cookie de session : réponse 200 « null » (personne n'est connecté) plutôt que 401, qui s'affichait comme une erreur
// dans la console du navigateur à chaque page. Avec un cookie, verifyToken tranche : session valide, expirée (401) ou invalide (401).
const optionalSession=(req,res,next)=>{
    if(!req.cookies?.token){
        return res.status(200).json(null)
    }
    return verifyToken(req,res,next)
}

// Les routes sensibles ont chacune leur limiteur (par IP). check-auth et logout n'en ont pas : le front les appelle à chaque page.
router
    .post("/signup",authLimiters.signup,authController.signup)
    .post('/login',authLimiters.login,authController.login)
    .post("/verify-otp",authLimiters.verifyOtp,authController.verifyOtp)
    .post("/resend-otp",authLimiters.resendOtp,authController.resendOtp)
    .post("/forgot-password",authLimiters.forgotPassword,authController.forgotPassword)
    .post("/reset-password",authLimiters.resetPassword,authController.resetPassword)
    .get("/check-auth",optionalSession,authController.checkAuth)
    .get('/logout',authController.logout)


module.exports=router
