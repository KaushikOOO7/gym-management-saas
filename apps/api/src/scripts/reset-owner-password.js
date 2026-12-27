import bcrypt from "bcryptjs";
import { prisma } from "../config/prisma.js";

const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
const newPassword = process.env.NEW_OWNER_PASSWORD;

async function resetPassword() {
    try {
        if (!email || !newPassword || newPassword.length < 12) {
            throw new Error("Provide an email and a password of at least 12 characters.");
        }

        const owner = await prisma.user.findUnique({
            where: { email }
        });

        if (!owner) {
            throw new Error(`No account found for ${email}`);
        }

        const hashedPassword = await bcrypt.hash(newPassword, 12);

        await prisma.user.update({
            where: { id: owner.id },
            data: { password: hashedPassword }
        });

        console.log("Owner password updated successfully!");
        console.log("Account:", owner.email);

    } catch (error) {
        console.error("Password reset failed:", error.message);
        process.exitCode = 1;
    } finally {
        await prisma.$disconnect();
    }
}

resetPassword();