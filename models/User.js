const mongoose=require("mongoose")
const {Schema}=mongoose

const userSchema=new Schema({
    name:{
        type:String,
        required:true
    },
    email:{
        type:String,
        unique:true,
        required:true
    },
    password:{
        type:String,
        required:true
    },
    isVerified:{
        type:Boolean,
        default:false
    },
    isAdmin:{
        type:Boolean,
        default:false
    },
    // acceptation des conditions d'utilisation et de la politique de confidentialité à l'inscription
    // (absents pour les comptes créés avant l'ajout de cette règle)
    termsAcceptedAt:{
        type:Date
    },
    termsVersion:{
        type:String
    }
})

module.exports=mongoose.model("User",userSchema)
