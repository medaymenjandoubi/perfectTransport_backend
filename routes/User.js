const express=require("express")
const userController=require("../controllers/User")
const { verifyToken } = require("../middleware/VerifyToken")
const { verifySelfOrAdmin } = require("../middleware/VerifyAdmin")
const { accountLimiter } = require("../middleware/RateLimit")
const router=express.Router()

router
    .patch("/me/password",accountLimiter,verifyToken,userController.changePassword)
    .delete("/me",accountLimiter,verifyToken,userController.deleteMe)
    .get("/:id",verifyToken,verifySelfOrAdmin,userController.getById)

module.exports=router
