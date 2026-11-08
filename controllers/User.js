const bcrypt=require("bcryptjs")
const User=require("../models/User")
const Otp=require("../models/OTP")
const PasswordResetToken=require("../models/PasswordResetToken")
const { passwordError }=require("../utils/PasswordPolicy")
const { isValidId }=require("../utils/ObjectId")
const { cookieOptions }=require("../utils/CookieOptions")

exports.getById=async(req,res)=>{
    try {
        const {id}=req.params
        const user=isValidId(id)?await User.findById(id):null
        if(!user){
            return res.status(404).json({message:"Utilisateur introuvable"})
        }
        const result=user.toObject()
        delete result.password
        res.status(200).json(result)

    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Impossible de récupérer vos informations, veuillez réessayer plus tard"})
    }
}

// utilisateur du jeton ; s'il a été supprimé entre-temps, le cookie de session est retiré et la réponse est 401
const currentUser=async(req,res)=>{
    const user=await User.findById(req.user._id)
    if(!user){
        const {maxAge,...clearOptions}=cookieOptions()
        res.clearCookie('token',clearOptions)
        res.status(401).json({message:"Session invalide, veuillez vous reconnecter"})
        return null
    }
    return user
}

// PATCH /users/me/password : { currentPassword, newPassword }
exports.changePassword=async(req,res)=>{
    try {
        const user=await currentUser(req,res)
        if(!user) return

        const {currentPassword,newPassword}=req.body||{}

        if(typeof currentPassword!=='string' || !currentPassword || !(await bcrypt.compare(currentPassword,user.password))){
            return res.status(400).json({message:"Le mot de passe actuel est incorrect"})
        }

        // même règle que l'inscription et la réinitialisation
        const problem=passwordError(newPassword)
        if(problem){
            return res.status(400).json({message:problem})
        }

        if(newPassword===currentPassword){
            return res.status(400).json({message:"Le nouveau mot de passe doit être différent de l'actuel"})
        }

        await User.findByIdAndUpdate(user._id,{password:await bcrypt.hash(newPassword,10)})
        res.status(200).json({message:"Votre mot de passe a été modifié"})
    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Une erreur est survenue, veuillez réessayer plus tard"})
    }
}

// DELETE /users/me : { password } — droit à l'effacement : supprime le compte et ses jetons (code de vérification, réinitialisation).
// Le dernier compte administrateur ne peut pas être supprimé : le site n'aurait plus personne pour le gérer.
exports.deleteMe=async(req,res)=>{
    try {
        const user=await currentUser(req,res)
        if(!user) return

        const {password}=req.body||{}
        if(typeof password!=='string' || !password || !(await bcrypt.compare(password,user.password))){
            return res.status(400).json({message:"Le mot de passe est incorrect"})
        }

        if(user.isAdmin){
            const admins=await User.countDocuments({isAdmin:true})
            if(admins<=1){
                return res.status(409).json({message:"Vous êtes le dernier compte administrateur : il ne peut pas être supprimé. Nommez d'abord un autre administrateur."})
            }
        }

        await Otp.deleteMany({user:user._id})
        await PasswordResetToken.deleteMany({user:user._id})
        await User.findByIdAndDelete(user._id)

        const {maxAge,...clearOptions}=cookieOptions()
        res.clearCookie('token',clearOptions)
        res.status(200).json({message:"Votre compte a été supprimé"})
    } catch (error) {
        console.log(error);
        res.status(500).json({message:"Une erreur est survenue, veuillez réessayer plus tard"})
    }
}
