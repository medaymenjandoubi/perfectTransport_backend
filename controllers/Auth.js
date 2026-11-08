const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const bcrypt=require('bcryptjs');
const { sendMail } = require("../utils/Emails");
const { generateOTP } = require("../utils/GenerateOtp");
const Otp = require("../models/OTP");
const { sanitizeUser } = require("../utils/SanitizeUser");
const { generateToken } = require("../utils/GenerateToken");
const PasswordResetToken = require("../models/PasswordResetToken");
const { passwordError } = require("../utils/PasswordPolicy");
const { formatDuration } = require("../utils/Durations");
const { cookieOptions } = require("../utils/CookieOptions");
const { TERMS_VERSION } = require("../utils/Terms");

const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex')

// PASSWORD_RESET_EXPIRATION_TIME in milliseconds, 15 minutes by default
const resetTokenLifetime = () => Number(process.env.PASSWORD_RESET_EXPIRATION_TIME) > 0 ? Number(process.env.PASSWORD_RESET_EXPIRATION_TIME) : 900000

// OTP_EXPIRATION_TIME in milliseconds, 2 minutes by default (same value as .env.example)
const otpLifetime = () => Number(process.env.OTP_EXPIRATION_TIME) > 0 ? Number(process.env.OTP_EXPIRATION_TIME) : 120000

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))

// valid bcrypt hash of a random string, only used to equalize login timing
const DUMMY_HASH = "$2a$10$CwTycUXWue0Thq9StjUM0uJ8k5s2gQ1wWvS1y8m4mVQq0Yc5hZ1b2"

exports.signup=async(req,res)=>{
    try {
        // acceptance of the terms of use and privacy policy is mandatory, and recorded with the date and the version
        if(req.body.termsAccepted!==true){
            return res.status(400).json({message:"Vous devez accepter les conditions générales d'utilisation et la politique de confidentialité"})
        }

        // same password rule as the front (8 characters minimum)
        const passwordProblem=passwordError(req.body.password)
        if(passwordProblem){
            return res.status(400).json({message:passwordProblem})
        }

        // name and email must be plain strings : the email is used as a mail recipient (verification code, reset link)
        // and in database queries, so objects, lists or several addresses in one field are refused
        const nameValue=typeof req.body.name==='string'?req.body.name.trim():''
        if(!nameValue || nameValue.length>100){
            return res.status(400).json({message:"Veuillez saisir votre nom (100 caractères maximum)"})
        }
        const emailValue=typeof req.body.email==='string'?req.body.email.trim():''
        if(emailValue.length>200 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(emailValue)){
            return res.status(400).json({message:"Adresse email invalide"})
        }
        req.body.name=nameValue
        req.body.email=emailValue

        const existingUser=await User.findOne({email:req.body.email})

        // if user already exists
        if(existingUser){
            return res.status(400).json({message:"Un compte existe déjà avec cet email"})
        }

        // hashing the password
        const hashedPassword=await bcrypt.hash(req.body.password,10)
        req.body.password=hashedPassword

        // creating new user
        const {name,email,password}=req.body
        const createdUser=new User({name,email,password,termsAcceptedAt:new Date(),termsVersion:TERMS_VERSION})
        await createdUser.save()

        // getting secure user info
        const secureInfo=sanitizeUser(createdUser)

        // generating jwt token
        const token=generateToken(secureInfo)

        // sending jwt token in the response cookies
        res.cookie('token',token,cookieOptions())

        res.status(201).json(sanitizeUser(createdUser))

    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Une erreur est survenue lors de l'inscription, veuillez réessayer plus tard"})
    }
}

exports.login=async(req,res)=>{
    try {
        // checking if user exists or not
        const existingUser=await User.findOne({email:req.body.email})

        // bcrypt always runs (dummy hash if the email is unknown) so response time does not reveal which accounts exist
        const passwordMatches=await bcrypt.compare(req.body.password,existingUser?existingUser.password:DUMMY_HASH)

        // if exists and password matches the hash
        if(existingUser && passwordMatches){

            // getting secure user info
            const secureInfo=sanitizeUser(existingUser)

            // generating jwt token
            const token=generateToken(secureInfo)

            // sending jwt token in the response cookies
            res.cookie('token',token,cookieOptions())
            return res.status(200).json(sanitizeUser(existingUser))
        }

        res.clearCookie('token');
        return res.status(404).json({message:"Email ou mot de passe incorrect"})
    } catch (error) {
        console.log(error);
        res.status(500).json({message:'Une erreur est survenue lors de la connexion, veuillez réessayer plus tard'})
    }
}

exports.verifyOtp=async(req,res)=>{
    try {
        // checks if user id is existing in the user collection
        const isValidUserId=await User.findById(req.body.userId)

        // if user id does not exists then returns a 404 response
        if(!isValidUserId){
            return res.status(404).json({message:'Utilisateur introuvable pour ce code de vérification'})
        }

        // checks if otp exists by that user id
        const isOtpExisting=await Otp.findOne({user:isValidUserId._id})

        // if otp does not exists then returns a 404 response
        if(!isOtpExisting){
            return res.status(404).json({message:'Aucun code de vérification trouvé, demandez-en un nouveau'})
        }

        // checks if the otp is expired, if yes then deletes the otp and returns response accordinly
        if(isOtpExisting.expiresAt < new Date()){
            await Otp.findByIdAndDelete(isOtpExisting._id)
            return res.status(400).json({message:"Le code de vérification a expiré, demandez-en un nouveau"})
        }
        
        // checks if otp is there and matches the hash value then updates the user verified status to true and returns the updated user
        if(isOtpExisting && (await bcrypt.compare(req.body.otp,isOtpExisting.otp))){
            await Otp.findByIdAndDelete(isOtpExisting._id)
            const verifiedUser=await User.findByIdAndUpdate(isValidUserId._id,{isVerified:true},{new:true})
            return res.status(200).json(sanitizeUser(verifiedUser))
        }

        // in default case if none of the conidtion matches, then return this response
        return res.status(400).json({message:'Code de vérification invalide ou expiré'})


    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Une erreur est survenue lors de la vérification du code"})
    }
}

exports.resendOtp=async(req,res)=>{
    try {
        const existingUser=await User.findById(req.body.user)

        if(!existingUser){
            return res.status(404).json({message:"Utilisateur introuvable"})
        }

        await Otp.deleteMany({user:existingUser._id})

        const otp=generateOTP()
        const hashedOtp=await bcrypt.hash(otp,10)

        const newOtp=new Otp({user:req.body.user,otp:hashedOtp,expiresAt:Date.now()+otpLifetime()})
        await newOtp.save()

        await sendMail(existingUser.email,`Perfect Transport — Code de vérification`,`<p>Bonjour,</p><p>Votre code de vérification Perfect Transport est : <b>${otp}</b></p><p>Ce code est valable ${formatDuration(otpLifetime())}. Ne le communiquez à personne.</p>`)

        // expiresInSeconds : durée de validité réelle du code, affichée par le front
        res.status(201).json({message:"Code de vérification envoyé",expiresInSeconds:Math.round(otpLifetime()/1000)})
    } catch (error) {
        res.status(500).json({message:"Une erreur est survenue lors de l'envoi du code, veuillez réessayer plus tard"})
        console.log(error);
    }
}

exports.forgotPassword=async(req,res)=>{
    const email=req.body.email
    if(typeof email!=='string' || !email.trim()){
        return res.status(400).json({message:"Veuillez saisir votre adresse email"})
    }

    // same answer whether the account exists or not, sent before any work so that neither
    // the content nor the response time reveals which emails are registered
    res.status(200).json({message:"Si un compte existe pour cet email, un lien de réinitialisation vient d'être envoyé"})

    try {
        const isExistingUser=await User.findOne({email:email.trim()})

        if(!isExistingUser){
            return
        }

        await PasswordResetToken.deleteMany({user:isExistingUser._id})

        // random token sent by email ; only its SHA-256 hash is stored
        const resetToken=crypto.randomBytes(32).toString('hex')

        const newToken=new PasswordResetToken({user:isExistingUser._id,token:hashResetToken(resetToken),expiresAt:Date.now() + resetTokenLifetime()})
        await newToken.save()

        // ORIGIN may hold several comma-separated origins : the link uses the first one
        const frontUrl=(process.env.ORIGIN||"").split(",")[0].trim().replace(/\/+$/,"")
        const resetLink=`${frontUrl}/reset-password/${isExistingUser._id}/${resetToken}`

        // sends the password reset link to the user's mail
        await sendMail(isExistingUser.email,'Perfect Transport — Réinitialisation de votre mot de passe',`<p>Bonjour ${escapeHtml(isExistingUser.name)},</p>

        <p>Nous avons reçu une demande de réinitialisation du mot de passe de votre compte Perfect Transport. Pour choisir un nouveau mot de passe, cliquez sur le lien ci-dessous :</p>

        <p><a href="${resetLink}" target="_blank">Réinitialiser mon mot de passe</a></p>

        <p>Ce lien est valable ${formatDuration(resetTokenLifetime())} et ne peut être utilisé qu'une seule fois. Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email : votre mot de passe ne sera pas modifié.</p>

        <p>Cordialement,<br/>L'équipe Perfect Transport</p>`)

    } catch (error) {
        // the client already received the neutral answer : the failure is only logged
        console.log(error);
    }
}

exports.resetPassword=async(req,res)=>{
    try {
        const {userId,token,password}=req.body

        // unknown user, malformed id, missing or wrong token : same answer, nothing is revealed
        // "code" lets the front tell a dead link from a refused password without parsing the message
        const invalidLink=()=>res.status(400).json({message:"Lien invalide ou déjà utilisé",code:"invalid_link"})

        if(typeof userId!=='string' || !mongoose.isValidObjectId(userId) || typeof token!=='string' || !token){
            return invalidLink()
        }

        const isExistingUser=await User.findById(userId)
        if(!isExistingUser){
            return invalidLink()
        }

        const resetTokenDoc=await PasswordResetToken.findOne({user:isExistingUser._id})
        if(!resetTokenDoc){
            return invalidLink()
        }

        // constant-time comparison of the SHA-256 hashes (same length)
        const received=Buffer.from(hashResetToken(token),'hex')
        const stored=Buffer.from(resetTokenDoc.token,'hex')
        if(received.length!==stored.length || !crypto.timingSafeEqual(received,stored)){
            return invalidLink()
        }

        // valid token but expired : only now is it deleted
        if(resetTokenDoc.expiresAt < new Date()){
            await PasswordResetToken.findByIdAndDelete(resetTokenDoc._id)
            return res.status(410).json({message:"Lien expiré, redemandez une réinitialisation",code:"link_expired"})
        }

        // the password is checked once the link is known to be valid, and before the token is consumed :
        // a refused password leaves the link usable so the user can try again
        const passwordProblem=passwordError(password)
        if(passwordProblem){
            return res.status(400).json({message:passwordProblem,code:"invalid_password"})
        }

        const hashedPassword=await bcrypt.hash(password,10)

        // atomic delete : if two requests use the link at the same time, only one succeeds
        const consumed=await PasswordResetToken.findOneAndDelete({_id:resetTokenDoc._id})
        if(!consumed){
            return invalidLink()
        }

        await User.findByIdAndUpdate(isExistingUser._id,{password:hashedPassword})
        return res.status(200).json({message:"Mot de passe mis à jour avec succès"})

    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Une erreur est survenue lors de la réinitialisation du mot de passe, veuillez réessayer plus tard"})
    }
}

exports.logout=async(req,res)=>{
    try {
        const {maxAge,...clearOptions}=cookieOptions()
        res.clearCookie('token',clearOptions)
        res.status(200).json({message:'Déconnexion réussie'})
    } catch (error) {
        console.log(error);
    }
}

exports.checkAuth=async(req,res)=>{
    try {
        if(req.user){
            const user=await User.findById(req.user._id)
            // account deleted since the token was issued : the session is over
            if(!user){
                const {maxAge,...clearOptions}=cookieOptions()
                res.clearCookie('token',clearOptions)
                return res.sendStatus(401)
            }
            return res.status(200).json(sanitizeUser(user))
        }
        res.sendStatus(401)
    } catch (error) {
        console.log(error);
        res.sendStatus(500)
    }
}