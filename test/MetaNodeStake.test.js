const {ethers, upgrades} = require("hardhat");
const {expect} = require("chai");

describe("MetaNodeStake", function () {
    let metaNode, metaNodeStake, mockStakeToken;
    let owner, addr1, addr2;
    let startBlock, metaNodePerBlock;
    const ADMIN_ROLE = ethers.id("admin_role");
    const UPGRADE_ROLE = ethers.id("upgrade_role");

    beforeEach(async function () {
        [owner, addr1, addr2] = await ethers.getSigners();
        //部署MateNode合约
        const MateNode = await ethers.getContractFactory("MetaNode");
        metaNode = await MateNode.deploy();
        await metaNode.waitForDeployment();

        //部署MateNodeStake合约
        startBlock = await ethers.provider.getBlockNumber();
        //console.log("startBlock:", startBlock);
        metaNodePerBlock = ethers.parseUnits("100", 18);
        //console.log("metaNodePerBlock:", metaNodePerBlock);
        const MateNodeStake = await ethers.getContractFactory("MetaNodeStake", owner);
        metaNodeStake = await upgrades.deployProxy(MateNodeStake, [metaNode.target, startBlock, startBlock + 100, metaNodePerBlock], {initializer: "initialize"});
        await metaNodeStake.waitForDeployment();

        //部署mock stake token
        const MockStakeToken = await ethers.getContractFactory("StakeToken");
        mockStakeToken = await MockStakeToken.deploy();
        await mockStakeToken.waitForDeployment();

        await metaNode.transfer(metaNodeStake.target, ethers.parseUnits("1000000",18));
    });

    it("Should MetaNodeStake deploy success", async function () {
        expect(await metaNodeStake.MetaNode()).to.eq(metaNode.target);
        expect(await metaNodeStake.startBlock()).to.eq(startBlock);
        expect(await metaNodeStake.endBlock()).to.eq(startBlock + 100);
        expect(await metaNodeStake.MetaNodePerBlock()).to.eq(metaNodePerBlock);
        expect(await metaNodeStake.hasRole(ADMIN_ROLE, owner)).to.be.true;
        expect(await metaNodeStake.hasRole(UPGRADE_ROLE, owner)).to.be.true;
    });

    it('Should add ETH pool first successfully', async () => {
        const minDepositAmount = ethers.parseEther('0.01');
        const tx = await metaNodeStake.connect(owner).addPool(
            ethers.ZeroAddress,
            100,
            minDepositAmount,
            10,
            false
        )
        await expect(tx).to.emit(metaNodeStake, 'AddPool')

        const ethPool = await metaNodeStake.pool(0);
        expect(ethPool.stTokenAddress).to.eq(ethers.ZeroAddress);
        expect(ethPool.poolWeight).to.eq(100);
        expect(ethPool.minDepositAmount).to.eq(minDepositAmount);
        expect(ethPool.unstakeLockedBlocks).to.eq(10);
    });

    it('Should add pool with stToken first failed', async function () {
        const minDepositAmount = ethers.parseUnits('100', 18);
        await expect(metaNodeStake.connect(owner).addPool(
            mockStakeToken.target,
            100,
            minDepositAmount,
            10,
            false
        )).to.be.revertedWith('invalid staking token address');
    });

    it('Should add pool with stToken successfully after add ETH pool', async function () {
        await metaNodeStake.connect(owner).addPool(
            ethers.ZeroAddress,
            100,
            ethers.parseEther('0.01'),
            10,
            false
        )
        await metaNodeStake.connect(owner).addPool(
            mockStakeToken.target,
            100,
            ethers.parseUnits('100', 18),
            10,
            false
        )

        expect(await metaNodeStake.poolLength()).to.eq(2);
        const stakePool = await metaNodeStake.pool(1);
        expect(stakePool.stTokenAddress).to.eq(mockStakeToken.target);
        expect(stakePool.poolWeight).to.eq(100);
        expect(stakePool.minDepositAmount).to.eq(ethers.parseUnits('100', 18));
        expect(stakePool.unstakeLockedBlocks).to.eq(10);
    });

    it("Should update pool successfully", async function () {
        await metaNodeStake.connect(owner).addPool(
            ethers.ZeroAddress,
            100,
            ethers.parseEther('0.01'),
            10,
            false
        )
        await metaNodeStake.connect(owner).addPool(
            mockStakeToken.target,
            100,
            ethers.parseUnits('100', 18),
            10,
            false
        )
        await metaNodeStake.connect(owner).updatePool(1, ethers.parseUnits('1000', 18), 5);
        const stakePool = await metaNodeStake.pool(1);
        expect(stakePool.minDepositAmount).to.eq(ethers.parseUnits('1000', 18));
        expect(stakePool.unstakeLockedBlocks).to.eq(5);
    })

    it("Should setPoolWeight pool successfully", async function () {
        await metaNodeStake.connect(owner).addPool(
            ethers.ZeroAddress,
            100,
            ethers.parseEther('0.01'),
            10,
            false
        )
        await metaNodeStake.connect(owner).setPoolWeight(0, 200, false);
        const stakePool = await metaNodeStake.pool(0);
        expect(stakePool.poolWeight).to.eq(200);
    })

    describe("ETH operation successfully", function () {
        beforeEach(async function () {
            await metaNodeStake.connect(owner).addPool(ethers.ZeroAddress, 100, ethers.parseEther('0.01'), 10, false)
        })

        it("Should depositETH successfully", async function () {
            const amount = ethers.parseEther('0.1');
            //用户1存入 0.1 ETH
            const tx = await metaNodeStake.connect(addr1).depositETH({value: amount});
            expect(tx).to.emit(metaNodeStake, 'Deposit').withArgs(addr1.address, 0, amount)
            const ethPool = await metaNodeStake.pool(0);
            expect(ethPool.stTokenAddress).to.equal(ethers.ZeroAddress);
            expect(ethPool.stTokenAmount).to.equal(amount);
        })

        it("Should depositETH less than minDepositAmount failed", async function () {
            const amount = ethers.parseEther('0.001');
            //用户1存入 0.001 ETH
            await expect(metaNodeStake.connect(addr1).depositETH({value: amount})).to.be.revertedWith("deposit amount is too small");
        })

        it("Should unstake ETH successfully", async function () {
            const amount = ethers.parseEther('0.1');
            const unstakeAmount = ethers.parseEther('0.05');
            await metaNodeStake.connect(addr1).depositETH({value: amount});
            const tx = await metaNodeStake.connect(addr1).unstake(0, unstakeAmount);
            expect(tx).to.emit(metaNodeStake, "RequestUnstake").withArgs(addr1.address, 0, unstakeAmount);
            const ethPool = await metaNodeStake.pool(0);
            expect(ethPool.stTokenAmount).to.equal(amount - unstakeAmount);
            expect(await metaNodeStake.connect(addr1).stakingBalance(0, addr1.address)).to.equal(amount - unstakeAmount);
        })

        it("Should withdraw ETH successfully", async function () {
            const amount = ethers.parseEther('0.1');
            const unstakeAmount = ethers.parseEther('0.05');
            await metaNodeStake.connect(addr1).depositETH({value: amount});
            await metaNodeStake.connect(addr1).unstake(0, unstakeAmount);
            //进过10个区块
            for (let i = 0; i < 11; i++) {
                await ethers.provider.send("evm_mine");
            }
            //提现前的余额
            const balanceBefore = await ethers.provider.getBalance(addr1.address);
            //发起提现
            const tx = await metaNodeStake.connect(addr1).withdraw(0);
            //提现后的余额
            const balanceAfter = await ethers.provider.getBalance(addr1.address);
            const receipt = await tx.wait();
            const exceptAfterBalance = balanceBefore + unstakeAmount - receipt.gasUsed * tx.gasPrice;
            expect(balanceAfter).to.closeTo(exceptAfterBalance, ethers.parseEther("0.001"));
        })

        it('Should claim metaToken successfully', async function () {
            await metaNodeStake.connect(owner).addPool(
                mockStakeToken.target,
                100,
                ethers.parseUnits('100', 18),
                10,
                false
            )
            const amount = ethers.parseEther('0.1');
            await metaNodeStake.connect(addr1).depositETH({value: amount});
            //进过5个区块
            for (let i = 0; i < 5; i++) {
                await ethers.provider.send("evm_mine");
            }
            await metaNode.balanceOf(metaNodeStake.target).then(console.log);
            const beforeMetaTokenBalance = await metaNode.balanceOf(addr1.address);
            console.log("beforeMetaTokenBalance: ", beforeMetaTokenBalance)
            const pendingMetaToken = await metaNodeStake.pendingMetaNode(0, addr1.address);
            console.log("pendingMetaToken: ", pendingMetaToken)
            const tx = await metaNodeStake.connect(addr1).claim(0);
            expect(tx).to.emit(metaNodeStake, 'Claim');
            const afterMetaTokenBalance = await metaNode.balanceOf(addr1.address);
            console.log("afterMetaTokenBalance: ", afterMetaTokenBalance)
            expect(afterMetaTokenBalance).to.be.closeTo(beforeMetaTokenBalance + pendingMetaToken, ethers.parseUnits("50", 18));
        });
    });

    describe("StakeToken operation successfully", function () {
        beforeEach(async function () {
            await metaNodeStake.connect(owner).addPool(ethers.ZeroAddress, 100, ethers.parseEther('0.01'), 10, false)
            await metaNodeStake.connect(owner).addPool(mockStakeToken.target, 100, ethers.parseUnits('50', 18), 10, false)
            await mockStakeToken.transfer(addr1.address, ethers.parseUnits('200',18))
            await mockStakeToken.connect(addr1).approve(metaNodeStake.target, ethers.parseUnits('200', 18))
        })

        it("Should deposit st successfully", async function () {
            const amount = ethers.parseUnits('100', 18);
            //用户1存入 100个token
            const tx = await metaNodeStake.connect(addr1).deposit(1, amount);
            expect(tx).to.emit(metaNodeStake, 'Deposit').withArgs(addr1.address, 0, amount)
            const ethPool = await metaNodeStake.pool(1);
            expect(ethPool.stTokenAddress).to.equal(mockStakeToken.target);
            expect(ethPool.stTokenAmount).to.equal(amount);
        })

        it("Should deposit st less than minDepositAmount failed", async function () {
            const amount = ethers.parseUnits('10', 18);
            //用户1存入 10 st token
            await expect(metaNodeStake.connect(addr1).deposit(1, amount)).to.be.revertedWith("deposit amount is too small");
        })

        it("Should unstake st token successfully", async function () {
            const amount = ethers.parseUnits('100', 18);
            const unstakeAmount = ethers.parseUnits('50', 18);
            await metaNodeStake.connect(addr1).deposit(1, amount);
            const tx = await metaNodeStake.connect(addr1).unstake(1, unstakeAmount);
            expect(tx).to.emit(metaNodeStake, "RequestUnstake").withArgs(addr1.address, 1, unstakeAmount);
            const ethPool = await metaNodeStake.pool(1);
            expect(ethPool.stTokenAmount).to.equal(amount - unstakeAmount);
            expect(await metaNodeStake.connect(addr1).stakingBalance(1, addr1.address)).to.equal(amount - unstakeAmount);
        })

        it("Should withdraw st token successfully", async function () {
            const amount = ethers.parseUnits('100', 18);
            const unstakeAmount = ethers.parseUnits('50', 18);
            await metaNodeStake.connect(addr1).deposit(1, amount);
            await metaNodeStake.connect(addr1).unstake(1, unstakeAmount);
            //进过10个区块
            for (let i = 0; i < 11; i++) {
                await ethers.provider.send("evm_mine");
            }
            //提现前的余额
            const balanceBefore = await mockStakeToken.balanceOf(addr1.address);
            //发起提现
            const tx = await metaNodeStake.connect(addr1).withdraw(1);
            //提现后的余额
            const balanceAfter = await mockStakeToken.balanceOf(addr1.address);
            const receipt = await tx.wait();
            const exceptAfterBalance = balanceBefore + unstakeAmount ;
            expect(balanceAfter).to.closeTo(exceptAfterBalance, ethers.parseUnits("10", 18));
        })

        it('Should claim metaToken successfully', async function () {
            const amount = ethers.parseUnits('100', 18);
            await metaNodeStake.connect(addr1).deposit(1, amount);
            //进过5个区块
            for (let i = 0; i < 5; i++) {
                await ethers.provider.send("evm_mine");
            }
            await metaNode.balanceOf(metaNodeStake.target).then(console.log);
            const beforeMetaTokenBalance = await metaNode.balanceOf(addr1.address);
            console.log("beforeMetaTokenBalance: ", beforeMetaTokenBalance)
            const pendingMetaToken = await metaNodeStake.pendingMetaNode(1, addr1.address);
            console.log("pendingMetaToken: ", pendingMetaToken)
            const tx = await metaNodeStake.connect(addr1).claim(1);
            expect(tx).to.emit(metaNodeStake, 'Claim');
            const afterMetaTokenBalance = await metaNode.balanceOf(addr1.address);
            console.log("afterMetaTokenBalance: ", afterMetaTokenBalance)
            expect(afterMetaTokenBalance).to.be.closeTo(beforeMetaTokenBalance + pendingMetaToken, ethers.parseUnits("50", 18));
        });
    });
});